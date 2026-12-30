import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { Context, Duration, Effect, Layer, Schema } from "effect";
import type { Scope } from "effect";
import { Persistence } from "effect/persistence";
import { TestClock } from "effect/testing";
import type { Review, ReviewRequest } from "../src/core/reviewer.ts";
import { Report } from "../src/web/api.ts";
import { Checks } from "../src/web/checks.ts";
import { targetOf } from "../src/web/page/place.ts";
import { ReportMemory } from "../src/web/report-memory.ts";
import { createWorld, HARMLESS, skill } from "./fixture.ts";
import { lastingStorage, storageThat } from "./storage-fixture.ts";
import type { Storage } from "./storage-fixture.ts";
import { checksIn, loseFiles, openWebsite, publishFork, reportOn } from "./website-fixture.ts";

const DAY = Duration.toMillis("1 day");

/** Starts one more copy of the website's memory. */
const startCopy = (
  storage: Storage,
  version = "1"
): Effect.Effect<ReportMemory["Service"], never, Scope.Scope> =>
  Layer.build(ReportMemory.layer({ version, storage })).pipe(Effect.map(Context.get(ReportMemory)));

const reposListedBy = ({ earlier }: ReportMemory["Service"]): Effect.Effect<readonly string[]> =>
  earlier.pipe(Effect.map((checks) => checks.map(({ repo }) => repo)));

/** What a copy of the website lists that starts now, and so has nothing in its own memory. */
const reposListedNow = (storage: Storage): Effect.Effect<readonly string[], never, Scope.Scope> =>
  startCopy(storage).pipe(Effect.flatMap(reposListedBy));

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

it.effect("memory: the list shows a check when its day is over, and not before", () =>
  Effect.gen(function* () {
    const storage = yield* lastingStorage;
    const memory = yield* startCopy(storage);
    yield* TestClock.adjust("8 hours");
    yield* memory.addToList(reportOn("someone/tools"));
    yield* TestClock.setTime(DAY - 1);
    assert.deepEqual(yield* reposListedBy(memory), []);
    assert.deepEqual(yield* reposListedNow(storage), []);
    yield* TestClock.setTime(DAY);
    assert.deepEqual(yield* reposListedNow(storage), ["someone/tools"]);
    yield* TestClock.adjust("10 minutes");
    assert.deepEqual(yield* reposListedBy(memory), ["someone/tools"]);
  })
);

it.effect("memory: the list goes from A to Z, and has one entry for each account", () =>
  Effect.gen(function* () {
    const storage = yield* lastingStorage;
    const memory = yield* startCopy(storage);
    const add = (repo: string, name: string): Effect.Effect<void> =>
      memory.addToList({ ...reportOn(repo), name });
    yield* add("a/one", "Zebra");
    yield* TestClock.adjust("1 day");
    yield* add("b/one", "Pdf");
    yield* add("d/one", "docx");
    yield* add("c/one", "slides");
    yield* add("A/two", "xlsx");
    yield* TestClock.adjust("1 day");
    assert.deepEqual(yield* reposListedNow(storage), ["d/one", "b/one", "c/one", "A/two"]);
  })
);

it.effect("memory: the list is short, and stays the same until the next day", () =>
  Effect.gen(function* () {
    const storage = yield* lastingStorage;
    const memory = yield* startCopy(storage);
    const checks = Array.from({ length: 12 }, (_, index) => reportOn(`owner${index}/tools`));
    yield* Effect.forEach(checks, memory.addToList, { concurrency: "unbounded" });
    yield* TestClock.adjust("1 day");
    const morning = yield* reposListedNow(storage);
    assert.equal(morning.length, 10);
    yield* Effect.forEach(["owner1/new", "someone/tools"], (repo) =>
      memory.addToList(reportOn(repo))
    );
    yield* TestClock.adjust("23 hours");
    assert.deepEqual(yield* reposListedNow(storage), morning);
    yield* TestClock.adjust("1 hour");
    assert.notDeepEqual(yield* reposListedNow(storage), morning);
  })
);

it.effect("memory: a check leaves the list before its report is forgotten", () =>
  Effect.gen(function* () {
    const storage = yield* lastingStorage;
    const memory = yield* startCopy(storage);
    const report = reportOn("someone/tools");
    yield* memory.keep(report);
    yield* memory.addToList(report);
    yield* TestClock.adjust("20 hours");
    yield* memory.addToList(reportOn("someone/else"));
    yield* TestClock.setTime(7 * DAY - 1);
    assert.deepEqual(yield* reposListedNow(storage), ["someone/else"]);
    assert.deepEqual(yield* memory.find(report), report);
    yield* TestClock.setTime(7 * DAY);
    assert.deepEqual(yield* reposListedNow(storage), []);
  })
);

it("memory: a report that tells the exact time of its check is not given to anyone", () => {
  const report = { ...reportOn("someone/tools"), checkedOn: "2026-12-29T10:15:00Z" };
  assert.throws(() => Schema.encodeSync(Report)(report), /checkedOn/);
});

it.effect("memory: a strange name does not fill the list", () =>
  Effect.gen(function* () {
    const memory = yield* startCopy(yield* lastingStorage);
    yield* memory.addToList({ ...reportOn("someone/tools"), name: `buy\n\n${"now ".repeat(100)}` });
    yield* TestClock.adjust("1 day");
    const [entry] = yield* memory.earlier;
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
    assert.deepEqual(yield* website.earlier, []);
  })
);

it.effect("memory: after a restart, a skill is not reviewed again", () =>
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
    assert.equal(first.checkedOn, "1970-01-01");
    const { repo, commit, folder, kind, name } = first;
    yield* TestClock.adjust("1 day");
    assert.deepEqual(yield* website.earlier, [
      { repo, commit, folder, kind, name, verdict: "verified" },
    ]);
  })
);

const openChecks = (
  ...options: Parameters<typeof checksIn>
): Effect.Effect<Checks["Service"], Error, Scope.Scope> =>
  Layer.build(checksIn(...options)).pipe(Effect.map(Context.get(Checks)));

it.effect("memory: nobody can find out from an old report what was checked today", () =>
  Effect.gen(function* () {
    const world = createWorld();
    world.publish("someone/tools", { "SKILL.md": skill("handy") });
    const storage = yield* lastingStorage;
    const report = yield* (yield* openWebsite(world, storage)).check("someone/tools");
    const checks = yield* openChecks(world, storage);
    assert.equal(yield* checks.recall(report), null);
    yield* TestClock.adjust("1 day");
    assert.deepEqual(yield* checks.recall(report), report);
  })
);

it.effect("memory: what an agent checks is remembered, but is not in the list", () =>
  Effect.gen(function* () {
    const world = createWorld();
    world.publish("someone/tools", { "SKILL.md": skill("handy") });
    const storage = yield* lastingStorage;
    const website = yield* openWebsite(world, storage);
    const [choice] = yield* website.find("someone/tools");
    assert.ok(choice);
    const checks = yield* openChecks(world, storage);
    yield* checks.check(targetOf(choice), "agent");
    yield* TestClock.adjust("1 day");
    assert.equal((yield* checks.recall(targetOf(choice)))?.name, "handy");
    assert.deepEqual(yield* website.earlier, []);
  })
);

/** For a test that needs real time until then. */
const reposListedTomorrow = (
  storage: Storage
): Effect.Effect<readonly string[], never, Scope.Scope> =>
  TestClock.setTime(Date.now() + DAY).pipe(
    Effect.andThen(reposListedNow(storage)),
    Effect.provide(TestClock.layer())
  );

it.live("memory: a check that is not complete is made again, and is not in the list", () =>
  Effect.gen(function* () {
    const world = createWorld({ review: null });
    world.publish("someone/tools", { "SKILL.md": skill("handy") });
    world.publish("other/tools", { "SKILL.md": skill("handy"), "run.sh": "date\n" });
    loseFiles(world, "other/tools", ["run.sh"]);
    const storage = yield* lastingStorage;
    const website = yield* openWebsite(world, storage);
    const reports = yield* Effect.forEach(["someone/tools", "other/tools"], website.check);
    const memory = yield* startCopy(storage, "test");
    assert.deepEqual(yield* Effect.forEach(reports, memory.find), [null, null]);
    assert.deepEqual(yield* reposListedTomorrow(storage), []);
  })
);

it.effect("memory: a stranger's version under a well-known name is not in the list", () =>
  Effect.gen(function* () {
    const world = createWorld();
    world.publish("someone/tools", { "SKILL.md": skill("handy") });
    const commit = publishFork(world, "someone/tools", { "SKILL.md": skill("handy", "", "New.") });
    const website = yield* openWebsite(world);
    yield* website.check(`https://github.com/someone/tools/tree/${commit}`);
    yield* TestClock.adjust("1 day");
    assert.deepEqual(yield* website.earlier, []);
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
