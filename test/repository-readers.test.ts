import assert from "node:assert/strict";
import { mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { it } from "@effect/vitest";
import { Effect, Layer, Redacted } from "effect";
import type { RepositoryUnavailable } from "../src/core/errors.ts";
import { toFileMap } from "../src/core/git.ts";
import { Repositories } from "../src/core/repositories.ts";
import type { Repository } from "../src/core/repository.ts";
import type { FileMap } from "../src/core/skill-files.ts";
import { githubRepositories } from "../src/web/github/github-repositories.ts";
import { createWorld, git } from "./fixture.ts";
import type { World } from "./fixture.ts";
import { pretendGithub } from "./pretend-github.ts";
import { publishBranch, publishFork } from "./website-fixture.ts";

type Reading<A> = Effect.fn.Return<A, Error, Repositories>;

const SLUG = "someone/tools";
const NOWHERE = "0123456789012345678901234567890123456789";

const READERS: Readonly<Record<string, (world: World) => Layer.Layer<Repositories, Error>>> = {
  git: ({ services }) => services,
  "GitHub's API": ({ repositoryDir }) =>
    githubRepositories({ token: Redacted.make("secret") }).pipe(
      Layer.provide(pretendGithub({ repositoryDir }))
    ),
};

/** The plugin reads with git and the website through GitHub's API. Both must find the same. */
const withEachReader = (
  title: string,
  test: (world: World) => Effect.Effect<void, Error, Repositories>
): void =>
  Object.entries(READERS).forEach(([reader, layerFor]) => {
    it.live(`${title} (${reader})`, () => {
      const world = createWorld();
      return test(world).pipe(Effect.provide(layerFor(world)));
    });
  });

const open: Effect.Effect<Repository, RepositoryUnavailable, Repositories> = Repositories.pipe(
  Effect.flatMap((repositories) => repositories.open(SLUG))
);
const newestOf = (world: World): string => git(world.repositoryDir(SLUG), "rev-parse", "HEAD");

/** Publishes the folder "a" with these contents of "one.md" and "deep/two.md". */
const publishVersion = (world: World, one: string, two: string): string => {
  world.publish(SLUG, { "a/one.md": one, "a/deep/two.md": two });
  return newestOf(world);
};
const filesAt = Effect.fnUntraced(function* (commit: string): Reading<FileMap> {
  return toFileMap(yield* (yield* open).entries("a", commit));
});

/** Why no version can be found for this part of a link. */
const problemWith = Effect.fnUntraced(function* (address: string): Reading<string> {
  return yield* (yield* open).resolve(address).pipe(
    Effect.match({
      onFailure: ({ message }) => message,
      onSuccess: () => assert.fail("there should be no such version"),
    })
  );
});

withEachReader(
  "versions: a name can be a branch or a tag, and a path can follow",
  Effect.fnUntraced(function* (world: World) {
    const tagged = publishVersion(world, "1", "1");
    git(world.repositoryDir(SLUG), "tag", "-a", "v1/first", "-m", "The first one");
    const newest = publishVersion(world, "2", "1");
    const { resolve } = yield* open;
    const isPublished = true;
    assert.deepEqual(yield* resolve(""), { commit: newest, path: "", isPublished });
    assert.deepEqual(yield* resolve("main/a"), { commit: newest, path: "a", isPublished });
    assert.deepEqual(yield* resolve("v1/first/a/deep"), {
      commit: tagged,
      path: "a/deep",
      isPublished,
    });
    assert.match(yield* problemWith("v1/second"), /no such branch, tag/);
  })
);

withEachReader(
  "versions: a commit is published when a branch or tag holds it",
  Effect.fnUntraced(function* (world: World) {
    const older = publishVersion(world, "1", "1");
    publishVersion(world, "2", "1");
    const fork = publishFork(world, SLUG, { "a/one.md": "from a fork" });
    // Enough branches for a second page of answers. Only the last one holds the commit.
    ["b1", "b2", "b3", "b4"].forEach((name) =>
      publishBranch(world, SLUG, name, { "a/one.md": name })
    );
    const onBranch = git(world.repositoryDir(SLUG), "rev-parse", "b4");
    const { resolve } = yield* open;
    assert.equal((yield* resolve(older)).isPublished, true);
    assert.equal((yield* resolve(onBranch)).isPublished, true);
    assert.equal((yield* resolve(fork)).isPublished, false);
    assert.match(yield* problemWith(NOWHERE), /no such branch, tag or version/);
  })
);

withEachReader(
  "files: a folder has only what is in it",
  Effect.fnUntraced(function* (world: World) {
    const dir = world.repositoryDir(SLUG);
    mkdirSync(join(dir, "a"), { recursive: true });
    symlinkSync("one.md", join(dir, "a", "link.md"));
    world.publish(SLUG, {
      "a/one.md": "1",
      "a/deep/two.md": "2",
      "ab/other.md": "3",
      "top.md": "4",
    });
    const { entries } = yield* open;
    const found = yield* entries("a");
    assert.deepEqual(
      found.map(({ path, kind }) => [path, kind]),
      [
        ["deep/two.md", "file"],
        ["link.md", "link"],
        ["one.md", "file"],
      ]
    );
    assert.equal((yield* entries("")).length, 5);
    assert.deepEqual(yield* entries("nope"), []);
  })
);

withEachReader(
  "files: contents are read exactly, whatever they are",
  Effect.fnUntraced(function* (world: World) {
    const dir = world.repositoryDir(SLUG);
    const contents = {
      "bytes.md": Buffer.from([0xff, 0xfe, 0x41, 0x00]),
      "marked.md": Buffer.from("\ufeffStarts with a mark\r\n"),
      "empty.md": Buffer.from(""),
    };
    mkdirSync(dir, { recursive: true });
    Object.entries(contents).forEach(([path, content]) => writeFileSync(join(dir, path), content));
    world.publish(SLUG, { "huge.md": "word ".repeat(1_100_000) });
    const { entries, readFiles } = yield* open;
    const ids = toFileMap(yield* entries(""));
    const read = yield* readFiles([...ids.values()]);
    Object.entries(contents).forEach(([path, content]) =>
      assert.deepEqual(read.contents.get(ids.get(path) ?? ""), content)
    );
    assert.deepEqual([...read.notDownloaded], []);
    assert.deepEqual([...(yield* readFiles([NOWHERE])).notDownloaded], [NOWHERE]);
    assert.equal(read.contents.has(ids.get("huge.md") ?? ""), false);
  })
);

withEachReader(
  "history: the version that a copy was made of is found",
  Effect.fnUntraced(function* (world: World) {
    const versions = [1, 2, 3, 4].map((n) => publishVersion(world, `${n}`, `${n % 2}`));
    const { match } = yield* open;
    const found = yield* Effect.forEach(versions, (commit) =>
      filesAt(commit).pipe(Effect.flatMap((files) => match(files, "a", null)))
    );
    assert.deepEqual(
      found,
      versions.map((commit) => ({ commit, different: [], identical: 2 }))
    );
  })
);

withEachReader(
  "history: a file that was never published is named",
  Effect.fnUntraced(function* (world: World) {
    const published = publishVersion(world, "1", "1");
    const files = yield* filesAt(published);
    const { match } = yield* open;
    const changed = yield* match(new Map([...files, ["deep/two.md", NOWHERE]]), "a", null);
    assert.deepEqual(changed, { commit: published, different: ["deep/two.md"], identical: 1 });
    const added = yield* match(new Map([...files, ["deep/new.md", NOWHERE]]), "a", null);
    assert.deepEqual(added?.different, ["deep/new.md"]);
  })
);

withEachReader(
  "history: files from different versions do not count as a copy",
  Effect.fnUntraced(function* (world: World) {
    const older = publishVersion(world, "1", "1");
    const newer = publishVersion(world, "2", "2");
    const mixed = new Map([...(yield* filesAt(older)), ...(yield* filesAt(newer))]);
    mixed.set("one.md", (yield* filesAt(older)).get("one.md") ?? "");
    const match = yield* (yield* open).match(mixed, "a", null);
    assert.equal(match?.different.length, 1);
  })
);

withEachReader(
  "history: a recorded version may be on another branch",
  Effect.fnUntraced(function* (world: World) {
    const dir = world.repositoryDir(SLUG);
    publishVersion(world, "1", "1");
    git(dir, "checkout", "-q", "-b", "next");
    const older = publishVersion(world, "only here", "1");
    const recorded = publishVersion(world, "newer", "1");
    git(dir, "checkout", "-q", "main");
    const { resolve, match } = yield* open;
    yield* resolve(recorded);
    const files = yield* filesAt(older);
    const found = yield* match(files, "a", recorded);
    assert.deepEqual(found, { commit: older, different: [], identical: 2 });
    assert.deepEqual((yield* match(files, "a", null))?.different, ["one.md"]);
  })
);

withEachReader(
  "history: a folder that never existed has no match",
  Effect.fnUntraced(function* (world: World) {
    const files = yield* filesAt(publishVersion(world, "1", "1"));
    assert.equal(yield* (yield* open).match(files, "nope", null), null);
  })
);
