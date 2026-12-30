import { createHash, randomBytes } from "node:crypto";
import { Context, DateTime, Duration, Effect, Exit, Layer, Schema } from "effect";
import type { Scope } from "effect";
import { Persistable, Persistence, RateLimiter } from "effect/persistence";

export const KEY_LASTS = Duration.days(90);
export const CHECKS_PER_AGENT = 20;
/** Many agents forget their key after each conversation, and a whole office can share one address. */
export const KEYS_PER_ADDRESS = 20;
const KEYS_FOR_ALL = 100;
const KEY_BYTES = 32;
/** Lets people and secret scanners see what this is. */
const KEY_PREFIX = "skill_issue_";
/** Longer than this, and the agent hears that it should try again. */
const PATIENCE = "2 seconds";

const TOO_MANY_KEYS =
  "Too many new keys were made in the last hour. Use the key that you already have, or try again in an hour.";
const UNKNOWN_KEY = "This key is unknown or has expired.";
const AGENT_USED_UP = `This key has used its ${CHECKS_PER_AGENT} new checks for today. Results from earlier days can still be read.`;
const ALL_USED_UP =
  "All agents together have used up the new checks for today. Results from earlier days can still be read.";
const UNAVAILABLE = "Keys cannot be checked right now. Try again in a few minutes.";

/** Why an agent does not get what it asked for. The message is for the agent. */
export class AgentProblem extends Schema.TaggedError<AgentProblem>()("AgentProblem", {
  reason: Schema.Literals(["no key", "unknown key", "too many", "unavailable"]),
  message: Schema.String,
}) {}

/** A program with a key. Nobody knows who is behind it. */
export type Agent = Readonly<{ id: string; expiresAt: DateTime.Utc }>;
export type NewAgent = Agent & Readonly<{ key: string }>;

const hash = (text: string): string => createHash("sha256").update(text).digest("hex");

/** Whoever can read the storage finds no key in it. Without its record, a key is worth nothing. */
class KeyRecord extends Persistable.Class<{ payload: { id: string } }>()("KeyRecord", {
  primaryKey: ({ id }) => id,
  success: Schema.Struct({ expiresAt: Schema.DateTimeUtcFromString }),
}) {}

type Limit = Readonly<{ key: string; limit: number; window: Duration.Input }>;
type StoreProblem = Persistence.PersistenceError | Schema.SchemaError;

const reportUnavailable = ({ message }: Error): Effect.Effect<never, AgentProblem> =>
  Effect.logWarning(`Agents cannot use their keys: ${message}`).pipe(
    Effect.andThen(new AgentProblem({ reason: "unavailable", message: UNAVAILABLE }))
  );

/** Without its storage nothing limits an agent, so then it gets nothing. */
const orUnavailable = <A>(asked: Effect.Effect<A, StoreProblem>): Effect.Effect<A, AgentProblem> =>
  asked.pipe(Effect.timeout(PATIENCE), Effect.catch(reportUnavailable));

const countWith =
  (limiter: RateLimiter.RateLimiter) =>
  (limit: Limit, message: string): Effect.Effect<void, AgentProblem> =>
    limiter.consume({ ...limit, onExceeded: "fail" }).pipe(
      Effect.timeout(PATIENCE),
      Effect.catch((error) =>
        error._tag === "RateLimiterError" && error.reason._tag === "RateLimitExceeded"
          ? Effect.fail(new AgentProblem({ reason: "too many", message }))
          : reportUnavailable(error)
      )
    );

type Keys = Readonly<{
  /** Makes a key for whoever asks. Only this answer contains it. */
  register: (visitor: string) => Effect.Effect<NewAgent, AgentProblem>;
  find: (key: string) => Effect.Effect<Agent, AgentProblem>;
  /** Counts one new check, and fails when there were too many today. */
  countCheck: (agent: Agent) => Effect.Effect<void, AgentProblem>;
}>;

const make = Effect.fnUntraced(function* (
  checksPerDay: number
): Effect.fn.Return<Keys, never, Persistence.Persistence | RateLimiter.RateLimiter | Scope.Scope> {
  const store = yield* (yield* Persistence.Persistence).make({
    storeId: "agents",
    timeToLive: () => KEY_LASTS,
  });
  const count = countWith(yield* RateLimiter.RateLimiter);

  const register: Keys["register"] = Effect.fnUntraced(function* (visitor) {
    // The storage only gets a hash, and forgets it when the hour is over. That is no secret: whoever
    // has the hash can try all addresses.
    const address = hash(visitor);
    const window = "1 hour";
    yield* count({ key: `keys ${address}`, limit: KEYS_PER_ADDRESS, window }, TOO_MANY_KEYS);
    yield* count({ key: "keys", limit: KEYS_FOR_ALL, window }, TOO_MANY_KEYS);

    const key = `${KEY_PREFIX}${randomBytes(KEY_BYTES).toString("base64url")}`;
    const id = hash(key);
    const expiresAt = DateTime.addDuration(yield* DateTime.now, KEY_LASTS);
    yield* store.set(new KeyRecord({ id }), Exit.succeed({ expiresAt })).pipe(orUnavailable);
    return { id, key, expiresAt };
  });

  const find: Keys["find"] = Effect.fnUntraced(function* (key) {
    const id = hash(key);
    const record = yield* store.get(new KeyRecord({ id })).pipe(orUnavailable);
    if (record === undefined || Exit.isFailure(record)) {
      return yield* new AgentProblem({ reason: "unknown key", message: UNKNOWN_KEY });
    }
    return { id, ...record.value };
  });

  const countCheck: Keys["countCheck"] = Effect.fnUntraced(function* ({ id }) {
    const window = "1 day";
    yield* count({ key: `checks ${id}`, limit: CHECKS_PER_AGENT, window }, AGENT_USED_UP).pipe(
      // Deleting its record takes the key away from an agent.
      Effect.tapError(() => Effect.logInfo(`No new check for the agent ${id}`))
    );
    yield* count({ key: "checks", limit: checksPerDay, window }, ALL_USED_UP).pipe(
      Effect.tapError(() => Effect.logWarning("No new checks for any agent today"))
    );
  });

  return { register, find, countCheck };
});

type Options<E1, R1, E2, R2> = Readonly<{
  /** How many new checks all agents together may start in a day. */
  checksPerDay: number;
  storage: Layer.Layer<Persistence.Persistence, E1, R1>;
  limiter: Layer.Layer<RateLimiter.RateLimiter, E2, R2>;
}>;

/** Gives agents keys without asking for an account, and limits what they can do with them. */
export class Agents extends Context.Service<Agents, Keys>()("skill-issue/web/Agents") {
  static readonly layer = <E1, R1, E2, R2>({
    checksPerDay,
    storage,
    limiter,
  }: Options<E1, R1, E2, R2>): Layer.Layer<Agents, E1 | E2, R1 | R2> =>
    Layer.effect(Agents, make(checksPerDay)).pipe(
      // Effect makes a layer only once. Without `fresh`, keys would silently go where the engine
      // keeps its answers, and be counted where visitors are.
      Layer.provide(Layer.fresh(storage)),
      Layer.provide(Layer.fresh(limiter))
    );
}
