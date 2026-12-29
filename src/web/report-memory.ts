import { createHash } from "node:crypto";
import {
  Array as Arr,
  Context,
  Duration,
  Effect,
  Exit,
  Layer,
  Random,
  Schema,
  Semaphore,
} from "effect";
import type { Scope } from "effect";
import { Persistable, Persistence } from "effect/persistence";
import { ownerOf } from "../core/source.ts";
import { toSentence } from "../core/untrusted-text.ts";
import { EarlierCheck, Report } from "./api.ts";
import type { Target } from "./api.ts";
import { Day, earlierDays, today } from "./day.ts";

const REMEMBER_FOR = Duration.days(7);
/** The list ends a day earlier, so that it leads to reports that are still remembered. */
const DAYS_IN_LIST = Duration.toDays(REMEMBER_FOR) - 1;
const MOST_IN_LIST = 10;
/** Keeps the list small enough to read, whatever happens on one day. */
const MOST_FROM_ONE_DAY = 50;
/** Longer than any sensible name. A strange one must not fill the list. */
const MAX_NAME_IN_LIST = 64;
/** A check goes on without the memory when that takes longer. */
const PATIENCE = "2 seconds";
/** The list only changes at midnight. This is how late a copy of the website may notice. */
const READ_LIST_EVERY = "10 minutes";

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

/** What was checked on one day. Nobody may see it before that day is over. */
class DayKey extends Persistable.Class<{ payload: { day: Day } }>()("DayKey", {
  primaryKey: ({ day }) => `checked-on-${day}`,
  success: Schema.Array(EarlierCheck),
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
}: Report): EarlierCheck => ({
  repo,
  commit,
  folder,
  kind,
  name: toSentence(name, MAX_NAME_IN_LIST),
  verdict,
});

/** One account must not fill the list. */
const isSameAccount = (one: EarlierCheck, other: EarlierCheck): boolean =>
  ownerOf(one.repo) === ownerOf(other.repo);

/** Neither the choice nor the order tells what was checked last. */
const chooseForList = (
  newestFirst: readonly EarlierCheck[]
): Effect.Effect<readonly EarlierCheck[]> =>
  Random.shuffle(Arr.dedupeWith(newestFirst, isSameAccount)).pipe(
    Effect.map((checks) =>
      checks.slice(0, MOST_IN_LIST).toSorted((a, b) => a.name.localeCompare(b.name, "en"))
    )
  );

type Reports = Readonly<{
  find: (target: Target) => Effect.Effect<Report | null>;
  keep: (report: Report) => Effect.Effect<void>;
}>;

type List = Readonly<{
  /** The list shows it when the day is over. */
  addToList: (report: Report) => Effect.Effect<void>;
  /** Some of what was checked in the last days, but nothing from today. */
  earlier: Effect.Effect<readonly EarlierCheck[]>;
}>;

type Memory = Reports & List;
type Store = Persistence.PersistenceStore;

const rememberReports = (store: Store, version: string): Reports => ({
  find: (target) =>
    store.get(new ReportKey({ version, target })).pipe(
      Effect.map((stored) => valueOf(stored) ?? null),
      orElse(null)
    ),
  keep: (report) =>
    store
      .set(new ReportKey({ version, target: report }), Exit.succeed(report))
      .pipe(orElse(undefined)),
});

const readDays = (
  store: Store,
  days: readonly Day[]
): Effect.Effect<readonly EarlierCheck[], StoreProblem> =>
  store
    .getMany(days.map((day) => new DayKey({ day })))
    .pipe(Effect.map((stored) => stored.flatMap((checks) => valueOf(checks) ?? [])));

const readList = Effect.fnUntraced(function* (
  store: Store
): Effect.fn.Return<readonly EarlierCheck[], StoreProblem> {
  const days = yield* earlierDays(DAYS_IN_LIST);
  const checks = yield* readDays(store, days);
  // Every copy of the website makes the same choice, and keeps to it until the next day.
  return yield* chooseForList(checks).pipe(Random.withSeed(days.join()));
});

const addToToday = Effect.fnUntraced(function* (
  store: Store,
  report: Report
): Effect.fn.Return<void, StoreProblem> {
  const day = yield* today;
  const checks = [shorten(report), ...(yield* readDays(store, [day]))];
  const kept = Arr.dedupeWith(checks, isSameAccount).slice(0, MOST_FROM_ONE_DAY);
  yield* store.set(new DayKey({ day }), Exit.succeed(kept));
});

const listChecks = Effect.fnUntraced(function* (store: Store): Effect.fn.Return<List> {
  // Two copies of the website can still add something at the same moment, and then one entry is
  // lost. That is fine for a list like this.
  const oneAtATime = yield* Semaphore.make(1);
  return {
    addToList: (report) =>
      addToToday(store, report).pipe(orElse(undefined), Semaphore.withPermit(oneAtATime)),
    earlier: yield* Effect.cachedWithTTL(
      readList(store).pipe(orElse<readonly EarlierCheck[]>([])),
      READ_LIST_EVERY
    ),
  };
});

const make = Effect.fnUntraced(function* (
  version: string
): Effect.fn.Return<Memory, never, Persistence.Persistence | Scope.Scope> {
  const store = yield* (yield* Persistence.Persistence).make({
    storeId: "reports",
    timeToLive: () => REMEMBER_FOR,
  });
  return { ...rememberReports(store, version), ...(yield* listChecks(store)) };
});

type Options<E, R> = Readonly<{
  /** Reports of another version are not used: other rules or another model may judge differently. */
  version: string;
  storage: Layer.Layer<Persistence.Persistence, E, R>;
}>;

/** Remembers reports for everyone, and lists some of them from earlier days. */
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
