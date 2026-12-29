import { createHash } from "node:crypto";
import { Clock, Context, Duration, Effect, Exit, Layer, Schema, Semaphore } from "effect";
import type { Scope } from "effect";
import { Persistable, Persistence } from "effect/persistence";
import { ownerOf } from "../core/source.ts";
import { toSentence } from "../core/untrusted-text.ts";
import { RecentCheck, Report } from "./api.ts";
import type { Target } from "./api.ts";

const REMEMBER_FOR = Duration.days(7);
const MOST_RECENT = 10;
/** Longer than any sensible name. A strange one must not fill the list. */
const MAX_NAME_IN_LIST = 64;
/** A check goes on without the memory when that takes longer. */
const PATIENCE = "2 seconds";
/** Limits how often visitors make this website read the list. */
const READ_LIST_EVERY = "30 seconds";

/** The same version of a skill, judged by the same rules and the same model. */
class ReportKey extends Persistable.Class<{ payload: { version: string; target: Target } }>()(
  "ReportKey",
  {
    primaryKey: ({ version, target: { repo, commit, folder, kind } }) =>
      createHash("sha256")
        .update(JSON.stringify([version, repo.toLowerCase(), commit, folder, kind]))
        .digest("hex"),
    success: Report,
  }
) {}

class RecentKey extends Persistable.Class()("RecentKey", {
  primaryKey: () => "recent",
  success: Schema.Array(RecentCheck),
}) {}

type StoreProblem = Persistence.PersistenceError | Schema.SchemaError;

/** Without its memory the website only does more work, so a problem with it is no reason to fail. */
const orElse =
  <B>(instead: B) =>
  <A>(asked: Effect.Effect<A, StoreProblem>): Effect.Effect<A | B> =>
    asked.pipe(
      Effect.timeout(PATIENCE),
      Effect.catch(({ message }) =>
        Effect.logWarning(`Reports are not remembered: ${message}`).pipe(Effect.as(instead))
      )
    );

const valueOf = <A>(stored: Exit.Exit<A> | undefined): A | undefined =>
  stored && Exit.isSuccess(stored) ? stored.value : undefined;

const shorten = ({
  repo,
  commit,
  folder,
  kind,
  name,
  assessment: { verdict },
  checkedAt,
}: Report): RecentCheck => ({
  repo,
  commit,
  folder,
  kind,
  name: toSentence(name, MAX_NAME_IN_LIST),
  verdict,
  checkedAt,
});

type Memory = Readonly<{
  find: (target: Target) => Effect.Effect<Report | null>;
  keep: (report: Report) => Effect.Effect<void>;
  /** Puts it at the top of the list that everyone sees. */
  announce: (report: Report) => Effect.Effect<void>;
  /** The newest comes first. */
  recent: Effect.Effect<readonly RecentCheck[]>;
}>;

const make = Effect.fnUntraced(function* (
  version: string
): Effect.fn.Return<Memory, never, Persistence.Persistence | Scope.Scope> {
  const store = yield* (yield* Persistence.Persistence).make({
    storeId: "reports",
    timeToLive: () => REMEMBER_FOR,
  });
  const oneAtATime = yield* Semaphore.make(1);

  const readList = Effect.gen(function* () {
    // A list in the format of an older version counts as none.
    const stored = yield* store
      .get(new RecentKey())
      .pipe(Effect.catchTag("SchemaError", () => Effect.undefined));
    const oldest = (yield* Clock.currentTimeMillis) - Duration.toMillis(REMEMBER_FOR);
    return (valueOf(stored) ?? []).filter(({ checkedAt }) => checkedAt > oldest);
  });
  const [recent, readAgain] = yield* Effect.cachedInvalidateWithTTL(
    readList.pipe(orElse<readonly RecentCheck[]>([])),
    READ_LIST_EVERY
  );

  return ReportMemory.of({
    find: (target) =>
      store.get(new ReportKey({ version, target })).pipe(
        Effect.map((stored) => valueOf(stored) ?? null),
        orElse(null)
      ),
    keep: (report) =>
      store
        .set(new ReportKey({ version, target: report }), Exit.succeed(report))
        .pipe(orElse(undefined)),
    // Two copies of the website can do this at the same moment, and then one entry is lost. That
    // is fine for a list like this.
    announce: (report) =>
      readList.pipe(
        // One account cannot fill the list.
        Effect.map((checks) => checks.filter(({ repo }) => ownerOf(repo) !== ownerOf(report.repo))),
        Effect.map((others) => [shorten(report), ...others].slice(0, MOST_RECENT)),
        Effect.flatMap((checks) => store.set(new RecentKey(), Exit.succeed(checks))),
        orElse(undefined),
        Effect.andThen(readAgain),
        Semaphore.withPermit(oneAtATime)
      ),
    recent,
  });
});

type Options<E, R> = Readonly<{
  /** Reports of another version are not used: other rules or another model may judge differently. */
  version: string;
  storage: Layer.Layer<Persistence.Persistence, E, R>;
}>;

/** Remembers reports for everyone, and which of them were made last. */
export class ReportMemory extends Context.Service<ReportMemory, Memory>()(
  "skill-issue/web/ReportMemory"
) {
  static readonly layer = <E, R>({
    version,
    storage,
  }: Options<E, R>): Layer.Layer<ReportMemory, E, R> =>
    Layer.effect(ReportMemory, make(version)).pipe(
      // All of Effect's storages share one layer, which is only made once. Without `fresh`, reports
      // would silently go where the engine keeps its answers.
      Layer.provide(Layer.fresh(storage))
    );
}
