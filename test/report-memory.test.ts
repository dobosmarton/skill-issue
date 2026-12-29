import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { Context, Duration, Effect, Layer } from "effect";
import type { Scope } from "effect";
import { Persistence } from "effect/persistence";
import { TestClock } from "effect/testing";
import type { Review, ReviewRequest } from "../src/core/reviewer.ts";
import { ReportMemory } from "../src/web/report-memory.ts";
import { createWorld, HARMLESS, skill } from "./fixture.ts";
import { loseFiles, openWebsite, publishFork, reportOn } from "./website-fixture.ts";

type Storage = Layer.Layer<Persistence.Persistence>;
type Store = Persistence.BackingPersistence["Service"];

const storageWith = (make: Store["make"]): Storage =>
  Persistence.layer.pipe(Layer.provide(Layer.succeed(Persistence.BackingPersistence, { make })));

const storageThat = (answers: Effect.Effect<never, Persistence.PersistenceError>): Storage =>
  storageWith(() =>
    Effect.succeed({
      get: () => answers,
      getMany: () => answers,
      set: () => answers,
      setMany: () => answers,
      remove: () => answers,
      clear: answers,
    })
  );

/** Outlives the website, and others can write to it while its answer is on the way. */
const lastingStorage: Effect.Effect<Storage, never, Scope.Scope> = Layer.build(
  Persistence.layerBackingMemory
).pipe(
  Effect.map(Context.get(Persistence.BackingPersistence)),
  Effect.map((database) =>
    storageWith((storeId) =>
      database.make(storeId).pipe(
        Effect.map((store) => ({
          ...store,
          get: (key: string) => store.get(key).pipe(Effect.tap(Effect.yieldNow)),
        }))
      )
    )
  )
);

/** Starts one more copy of the website's memory. */
const startCopy = (
  storage: Storage,
  version = "1"
): Effect.Effect<ReportMemory["Service"], never, Scope.Scope> =>
  Layer.build(ReportMemory.layer({ version, storage })).pipe(Effect.map(Context.get(ReportMemory)));

it.effect("memory: every copy of the website knows a report, for seven days", () =>
  Effect.gen(function* () {
    const storage = yield* lastingStorage;
    const report = reportOn("someone/tools");
    yield* (yield* startCopy(storage)).keep(report);
    const other = yield* startCopy(storage);
    assert.deepEqual(yield* other.find(report), report);
    assert.deepEqual(yield* other.find({ ...report, repo: "Someone/Tools" }), report);
    assert.equal(yield* other.find({ ...report, commit: "b".repeat(40) }), null);
    yield* TestClock.adjust("7 days");
    assert.equal(yield* other.find(report), null);
  })
);

it.effect("memory: reports do not end up where the engine keeps its answers", () =>
  Effect.gen(function* () {
    const storage = yield* lastingStorage;
    const website = yield* ReportMemory.layer({ version: "1", storage }).pipe(
      Layer.provideMerge(Persistence.layerMemory),
      Layer.build
    );
    const report = reportOn("someone/tools");
    yield* Context.get(website, ReportMemory).keep(report);
    assert.deepEqual(yield* (yield* startCopy(storage)).find(report), report);
  })
);

it.effect("memory: a report by other rules or another model is not used", () =>
  Effect.gen(function* () {
    const storage = yield* lastingStorage;
    const report = reportOn("someone/tools");
    yield* (yield* startCopy(storage, "1")).keep(report);
    assert.equal(yield* (yield* startCopy(storage, "2")).find(report), null);
  })
);

it.effect("memory: the list starts with the newest, and has one entry for each account", () =>
  Effect.gen(function* () {
    const storage = yield* lastingStorage;
    const memory = yield* startCopy(storage);
    yield* Effect.forEach(["a/one", "b/one", "A/two"], (repo) => memory.announce(reportOn(repo)));
    const list = yield* (yield* startCopy(storage, "2")).recent;
    assert.deepEqual(
      list.map(({ repo }) => repo),
      ["A/two", "b/one"]
    );
  })
);

it.effect("memory: the list is short, also when many are checked at once", () =>
  Effect.gen(function* () {
    const memory = yield* startCopy(yield* lastingStorage);
    const reports = Array.from({ length: 12 }, (_, index) => reportOn(`owner${index}/tools`));
    yield* Effect.forEach(reports, memory.announce, { concurrency: "unbounded" });
    assert.equal((yield* memory.recent).length, 10);
  })
);

it.effect("memory: what was checked more than seven days ago leaves the list", () =>
  Effect.gen(function* () {
    const memory = yield* startCopy(yield* lastingStorage);
    yield* memory.announce(reportOn("old/tools"));
    yield* TestClock.adjust("4 days");
    yield* memory.announce({ ...reportOn("new/tools"), checkedAt: Duration.toMillis("4 days") });
    yield* TestClock.adjust("4 days");
    assert.deepEqual(
      (yield* memory.recent).map(({ repo }) => repo),
      ["new/tools"]
    );
  })
);

it.effect("memory: a strange name does not fill the list", () =>
  Effect.gen(function* () {
    const memory = yield* startCopy(yield* lastingStorage);
    yield* memory.announce({ ...reportOn("someone/tools"), name: `buy\n\n${"now ".repeat(100)}` });
    const [entry] = yield* memory.recent;
    assert.match(entry?.name ?? "", /^buy now now .{1,60}…$/);
  })
);

it.live.each([
  {
    storage: "is broken",
    answers: Effect.fail(new Persistence.PersistenceError({ message: "no" })),
  },
  { storage: "does not answer", answers: Effect.never },
])("memory: a check works when the storage $storage", ({ answers }) =>
  Effect.gen(function* () {
    const world = createWorld();
    world.publish("someone/tools", { "SKILL.md": skill("handy") });
    const website = yield* openWebsite(world, storageThat(answers));
    assert.equal((yield* website.check("someone/tools")).assessment.verdict, "verified");
    assert.deepEqual(yield* website.recent, []);
  })
);

it.live("memory: after a restart, a skill is not reviewed again", () =>
  Effect.gen(function* () {
    const reviews: string[] = [];
    const review = ({ name }: ReviewRequest): Review => {
      reviews.push(name);
      return HARMLESS;
    };
    const world = createWorld({ review });
    world.publish("someone/tools", { "SKILL.md": skill("handy") });
    const storage = yield* lastingStorage;
    const first = yield* (yield* openWebsite(world, storage)).check("someone/tools");
    const website = yield* openWebsite(world, storage);
    assert.deepEqual(yield* website.check("someone/tools"), first);
    assert.deepEqual(reviews, ["handy"]);
    const { repo, commit, folder, kind, name, checkedAt } = first;
    const verdict = "verified";
    assert.deepEqual(yield* website.recent, [
      { repo, commit, folder, kind, name, verdict, checkedAt },
    ]);
  })
);

it.live("memory: a check that is not complete is made again, and is not in the list", () =>
  Effect.gen(function* () {
    const world = createWorld({ review: null });
    world.publish("someone/tools", { "SKILL.md": skill("handy") });
    world.publish("other/tools", { "SKILL.md": skill("handy"), "run.sh": "date\n" });
    loseFiles(world, "other/tools", ["run.sh"]);
    const storage = yield* lastingStorage;
    const first = yield* openWebsite(world, storage);
    const before = yield* Effect.forEach(["someone/tools", "other/tools"], first.check);
    const second = yield* openWebsite(world, storage);
    const after = yield* Effect.forEach(["someone/tools", "other/tools"], second.check);
    before.forEach(({ checkedAt }, index) => assert.notEqual(after[index]?.checkedAt, checkedAt));
    assert.deepEqual(yield* second.recent, []);
  })
);

it.live("memory: a stranger's version under a well-known name is not in the list", () =>
  Effect.gen(function* () {
    const world = createWorld();
    world.publish("someone/tools", { "SKILL.md": skill("handy") });
    const commit = publishFork(world, "someone/tools", { "SKILL.md": skill("handy", "", "New.") });
    const website = yield* openWebsite(world);
    yield* website.check(`https://github.com/someone/tools/tree/${commit}`);
    assert.deepEqual(yield* website.recent, []);
  })
);

it.live("a report says whether its repository offers anything else", () =>
  Effect.gen(function* () {
    const world = createWorld();
    world.publish("one/tools", { "SKILL.md": skill("handy") });
    world.publish("two/tools", { "a/SKILL.md": skill("a"), "b/SKILL.md": skill("b") });
    const website = yield* openWebsite(world);
    const links = ["one/tools", "https://github.com/two/tools/tree/main/a"];
    const reports = yield* Effect.forEach(links, website.check);
    assert.deepEqual(
      reports.map(({ hasOthers }) => hasOthers),
      [false, true]
    );
  })
);
