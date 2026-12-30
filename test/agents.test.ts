import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { Context, Effect, Layer } from "effect";
import type { Scope } from "effect";
import { Persistence, RateLimiter } from "effect/persistence";
import { TestClock } from "effect/testing";
import { Agents } from "../src/web/agents/agents.ts";
import { memoryLimiter } from "../src/web/visitor-limits.ts";
import { lastingStorage, storageThat, storageThatNotes } from "./storage-fixture.ts";
import { agentsWith } from "./website-fixture.ts";

const HOME = "203.0.113.7";

const start = (
  ...options: Parameters<typeof agentsWith>
): Effect.Effect<Agents["Service"], never, Scope.Scope> =>
  Layer.build(agentsWith(...options)).pipe(Effect.map(Context.get(Agents)));

/** Why it was refused, or null when it was not. */
const refusal = <A>(asked: Effect.Effect<A, Error>): Effect.Effect<string | null> =>
  asked.pipe(Effect.match({ onFailure: ({ message }) => message, onSuccess: () => null }));

const times = <A, E>(count: number, asked: Effect.Effect<A, E>): Effect.Effect<readonly A[], E> =>
  Effect.forEach(Array.from({ length: count }), () => asked);

/** Notes what is counted, and always allows it. */
const storeThatNotes = (counted: string[]): Layer.Layer<RateLimiter.RateLimiterStore> =>
  Layer.effect(
    RateLimiter.RateLimiterStore,
    RateLimiter.RateLimiterStore.pipe(
      Effect.map((store) => ({
        ...store,
        fixedWindow: (options) =>
          Effect.sync(() => counted.push(options.key)).pipe(
            Effect.andThen(store.fixedWindow(options))
          ),
      }))
    )
  ).pipe(Layer.provide(RateLimiter.layerStoreMemory));

it.effect("agents: a key works for ninety days", () =>
  Effect.gen(function* () {
    const agents = yield* start();
    const { key, id, expiresAt } = yield* agents.register(HOME);
    yield* TestClock.adjust("89 days");
    assert.deepEqual(yield* agents.find(key), { id, expiresAt });
    yield* TestClock.adjust("1 day");
    assert.match((yield* refusal(agents.find(key))) ?? "", /unknown or has expired/);
  })
);

it.effect("agents: every copy of the website knows a key, but no storage holds it", () =>
  Effect.gen(function* () {
    const stored: string[] = [];
    const storage = yield* lastingStorage;
    const { key, id } = yield* (yield* start({ storage })).register(HOME);
    assert.equal((yield* (yield* start({ storage })).find(key)).id, id);
    const seen = yield* start({ storage: storageThatNotes(stored) });
    yield* seen.register(HOME);
    assert.equal(stored.length, 1);
    assert.doesNotMatch(stored.join(), /skill_issue_/);
  })
);

it.effect("agents: one address gets twenty keys in an hour, and others still get theirs", () =>
  Effect.gen(function* () {
    const agents = yield* start();
    yield* times(20, agents.register(HOME));
    assert.match((yield* refusal(agents.register(HOME))) ?? "", /Too many new keys/);
    assert.equal(yield* refusal(agents.register("203.0.113.8")), null);
    yield* TestClock.adjust("1 hour");
    assert.equal(yield* refusal(agents.register(HOME)), null);
  })
);

it.effect("agents: all addresses together get a hundred keys in an hour", () =>
  Effect.gen(function* () {
    const agents = yield* start();
    const addresses = Array.from({ length: 100 }, (_, index) => `203.0.113.${index}`);
    yield* Effect.forEach(addresses, agents.register);
    assert.match((yield* refusal(agents.register("198.51.100.1"))) ?? "", /Too many new keys/);
  })
);

it.effect("agents: one key starts twenty checks a day", () =>
  Effect.gen(function* () {
    const agents = yield* start();
    const agent = yield* agents.register(HOME);
    yield* times(20, agents.countCheck(agent));
    assert.match((yield* refusal(agents.countCheck(agent))) ?? "", /used its 20 new checks/);
    assert.equal(yield* refusal(agents.countCheck(yield* agents.register(HOME))), null);
    yield* TestClock.adjust("1 day");
    assert.equal(yield* refusal(agents.countCheck(agent)), null);
  })
);

it.effect("agents: all keys together share one budget", () =>
  Effect.gen(function* () {
    const agents = yield* start({ checksPerDay: 2 });
    const [one, other] = yield* Effect.all([agents.register(HOME), agents.register(HOME)]);
    yield* agents.countCheck(one);
    yield* agents.countCheck(other);
    assert.match((yield* refusal(agents.countCheck(one))) ?? "", /All agents together/);
  })
);

it.effect("agents: their checks are not counted where visitors are counted", () =>
  Effect.gen(function* () {
    const counted: string[] = [];
    const agents = yield* Agents.layer({
      checksPerDay: 50,
      storage: Persistence.layerMemory,
      limiter: RateLimiter.layer.pipe(Layer.provide(storeThatNotes(counted))),
    }).pipe(Layer.provideMerge(memoryLimiter), Layer.build, Effect.map(Context.get(Agents)));
    const agent = yield* agents.register(HOME);
    yield* agents.countCheck(agent);
    assert.equal(counted.length, 4);
    assert.ok(!counted.join().includes(HOME));
  })
);

it.effect("agents: without the storage, nobody gets a key or can use one", () =>
  Effect.gen(function* () {
    const problem = Effect.fail(new Persistence.PersistenceError({ message: "offline" }));
    const agents = yield* start({ storage: storageThat(problem) });
    assert.match((yield* refusal(agents.register(HOME))) ?? "", /Try again in a few minutes/);
    assert.match((yield* refusal(agents.find("a"))) ?? "", /Try again in a few minutes/);
  })
);
