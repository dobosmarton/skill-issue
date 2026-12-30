import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { Effect, Fiber, Layer, Logger, Redacted } from "effect";
import { TestClock } from "effect/testing";
import type { RepositoryUnavailable } from "../src/core/errors.ts";
import { toFileMap } from "../src/core/git.ts";
import type { TreeEntry } from "../src/core/git.ts";
import { Repositories } from "../src/core/repositories.ts";
import type { Repository } from "../src/core/repository.ts";
import { githubRepositories } from "../src/web/github/github-repositories.ts";
import { createWorld, git } from "./fixture.ts";
import type { World } from "./fixture.ts";
import { pretendGithub } from "./pretend-github.ts";
import { publishFork } from "./website-fixture.ts";

type Behaviour = Omit<Parameters<typeof pretendGithub>[0], "repositoryDir">;

const SLUG = "someone/tools";
const FILES = { "a/one.md": "1", "a/deep/two.md": "2", "b/three.md": "3", "top.md": "4" };

const readerOf = ({ repositoryDir }: World, behaviour: Behaviour = {}): Layer.Layer<Repositories> =>
  githubRepositories({ token: Redacted.make("secret") }).pipe(
    Layer.provide(pretendGithub({ repositoryDir, ...behaviour }))
  );
const open = (slug = SLUG): Effect.Effect<Repository, RepositoryUnavailable, Repositories> =>
  Repositories.pipe(Effect.flatMap((repositories) => repositories.open(slug)));

const createPublished = (): World => {
  const world = createWorld();
  world.publish(SLUG, FILES);
  return world;
};

it.effect("github: a private repository is refused like one that does not exist", () => {
  const world = createPublished();
  return Effect.gen(function* () {
    const hidden = yield* Effect.flip(open());
    const missing = yield* Effect.flip(open("someone/nothing"));
    assert.equal(hidden.reason, "it does not exist, or it is private");
    assert.equal(missing.reason, hidden.reason);
  }).pipe(Effect.provide(readerOf(world, { privateRepos: [SLUG] })));
});

it.effect("github: with too many tags to look at, a commit is not said to be from a fork", () => {
  const world = createPublished();
  const fork = publishFork(world, SLUG, { "a/one.md": "from a fork" });
  const tags = Array.from({ length: 16 }, (_, n) => `main:refs/tags/v${n}`);
  git(world.repositoryDir(SLUG), "fetch", "-q", ".", ...tags);
  return Effect.gen(function* () {
    const { resolve } = yield* open();
    const { reason } = yield* Effect.flip(resolve(fork));
    assert.match(reason, /too many branches and tags/);
  }).pipe(Effect.provide(readerOf(world)));
});

const listWith = (
  world: World,
  longestList: number
): Effect.Effect<readonly TreeEntry[], RepositoryUnavailable> =>
  open().pipe(
    Effect.flatMap(({ entries }) => entries("")),
    Effect.provide(readerOf(world, { longestList }))
  );

it.effect("github: a list that is cut off is put together from its folders", () =>
  Effect.gen(function* () {
    const world = createPublished();
    const whole = yield* listWith(world, Infinity);
    assert.equal(whole.length, 4);
    assert.deepEqual(yield* listWith(world, 3), whole);
  })
);

it.effect("github: a list that stays incomplete is never used", () =>
  Effect.gen(function* () {
    const world = createPublished();
    world.publish(SLUG, { "a/four.md": "4" });
    // The top has three entries and the folder "a" has four.
    const withoutFolder = yield* Effect.flip(listWith(world, 3));
    const withoutTop = yield* Effect.flip(listWith(world, 2));
    assert.equal(withoutFolder.reason, "it has too many files to list");
    assert.equal(withoutTop.reason, withoutFolder.reason);
  })
);

it.effect("github: many versions are compared in few requests", () => {
  const world = createWorld();
  const asked: string[] = [];
  const intercept = (question: string): undefined => void asked.push(question);
  Array.from({ length: 6 }, (_, n) =>
    world.publish(SLUG, { "a/one.md": `${n}`, "a/deep/two.md": `${n}` })
  );
  return Effect.gen(function* () {
    const { entries, match } = yield* open();
    const files = new Map([...toFileMap(yield* entries("a")), ["new.md", "0".repeat(40)]]);
    asked.length = 0;
    yield* match(files, "a", null);
    const count = (name: string): number => asked.filter((one) => one === name).length;
    // The newest version, then all others: first the folder "a" of each, then "deep" of each.
    assert.equal(count("Folder"), 4);
    assert.equal(count("History"), 2);
  }).pipe(Effect.provide(readerOf(world, { intercept })));
});

it.effect("github: a history with endless folders is given up", () => {
  const world = createPublished();
  const names = Array.from({ length: 80 }, (_, n) => `d${n}`);
  let requests = 0;
  /** Every folder has 80 folders in it, all different. */
  const intercept: Behaviour["intercept"] = (question, variables) => {
    if (question !== "Folder") return undefined;
    requests += 1;
    const answers = Object.entries(variables).flatMap(([name, at]) => {
      const entries = names.map((one) => ({ name: one, type: "tree", oid: `${at}/${one}` }));
      return name.endsWith("_at")
        ? [[name.replace(/at$/, "repository"), { object: { entries } }]]
        : [];
    });
    return Response.json({ data: Object.fromEntries(answers) });
  };
  const files = new Map(
    names.flatMap((one) => names.map((two) => [`${one}/${two}/x.md`, "0".repeat(40)]))
  );
  return Effect.gen(function* () {
    const { match } = yield* open();
    const { reason } = yield* Effect.flip(match(files, "a", null));
    assert.equal(reason, "its history is too large to compare with");
    assert.ok(requests <= 100, `${requests} requests`);
  }).pipe(Effect.provide(readerOf(world, { intercept })));
});

it.effect("github: a failure is tried again, and is not remembered", () => {
  const world = createPublished();
  const failures = [502, 502];
  const intercept = (question: string): Response | undefined => {
    const status = question === "trees" ? failures.pop() : undefined;
    return status === undefined ? undefined : new Response("", { status });
  };
  return Effect.gen(function* () {
    const { entries } = yield* open();
    const listing = yield* Effect.forkChild(Effect.flip(entries("")));
    yield* TestClock.adjust("1 second");
    assert.equal((yield* Fiber.join(listing)).reason, "GitHub did not answer");
    assert.equal(failures.length, 0);
    assert.equal((yield* entries("")).length, 4);
  }).pipe(Effect.provide(readerOf(world, { intercept })));
});

it.effect("github: files that cannot be read are reported, and the others are read", () => {
  const world = createPublished();
  const intercept = (question: string): Response | undefined =>
    question === "FileText"
      ? Response.json({ errors: [{ message: "Something went wrong" }] })
      : undefined;
  return Effect.gen(function* () {
    const { entries, readFiles } = yield* open();
    const ids = [...toFileMap(yield* entries("")).values()];
    const { contents, notDownloaded } = yield* readFiles(ids);
    assert.deepEqual([contents.size, notDownloaded.size], [4, 0]);
  }).pipe(Effect.provide(readerOf(world, { intercept })));
});

it.effect("github: the log says why there is no answer, and never shows the token", () => {
  const logged: string[] = [];
  const log = Logger.make(({ message }) => {
    logged.push(String(message));
  });
  const refused = githubRepositories({ token: Redacted.make("expired-token") }).pipe(
    Layer.provide(pretendGithub({ repositoryDir: createPublished().repositoryDir }))
  );
  return Effect.gen(function* () {
    const { reason } = yield* Effect.flip(open());
    assert.equal(reason, "GitHub did not answer");
    assert.match(logged.join("\n"), /401/);
    assert.doesNotMatch(logged.join("\n"), /expired-token/);
  }).pipe(Effect.provide([refused, Logger.layer([log])]));
});
