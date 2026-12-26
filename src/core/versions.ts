import { Effect } from "effect";
import { isPublished, read } from "./clone.ts";
import type { Clone, FromRepository, ReadingRepository } from "./clone.ts";
import { RepositoryUnavailable } from "./errors.ts";

/** The version of a repository that a link leads to. */
export type Version = Readonly<{
  commit: string;
  /** The folder or file in the link, "" for the whole repository. */
  path: string;
  /** False when none of the repository's branches or tags holds it: it may come from a fork. */
  isPublished: boolean;
}>;

const COMMIT = /^[0-9a-f]{40}$/;
const DEFAULT_BRANCH = "HEAD";
/** Branch names can contain slashes, so this many beginnings of the path are tried. */
const MAX_NAME_PARTS = 8;

const FETCH = "fetch -q --force --no-tags --no-write-fetch-head --filter=blob:none origin".split(
  " "
);
const ALL_BRANCHES_AND_TAGS = ["refs/heads/*:refs/remotes/origin/*", "refs/tags/*:refs/tags/*"];

const noSuchVersion = ({ slug }: Clone): RepositoryUnavailable =>
  new RepositoryUnavailable({ slug, reason: "it has no such branch, tag or version" });

const commitAt = (clone: Clone, ref: string): FromRepository<string> =>
  read(clone, ["rev-parse", "--verify", `${ref}^{commit}`]).pipe(
    Effect.map((output) => output.trim())
  );

const resolveCommit = Effect.fnUntraced(function* (
  clone: Clone,
  commit: string,
  path: string
): ReadingRepository<Version> {
  if (yield* isPublished(clone, commit)) return { commit, path, isPublished: true };
  yield* clone.git([...FETCH, ...ALL_BRANCHES_AND_TAGS]);
  if (yield* isPublished(clone, commit)) return { commit, path, isPublished: true };
  const { ok } = yield* clone.git([...FETCH, commit]);
  if (!ok) return yield* noSuchVersion(clone);
  return { commit, path, isPublished: false };
});

/** Tries the longest name first. A branch wins from a tag with the same name. */
const findName = Effect.fnUntraced(function* (
  clone: Clone,
  parts: readonly string[]
): ReadingRepository<Readonly<{ ref: string; length: number }>> {
  const candidates = parts.slice(0, MAX_NAME_PARTS).flatMap((_, index) => {
    const name = parts.slice(0, index + 1).join("/");
    return ["tags", "heads"].map((kind) => ({ ref: `refs/${kind}/${name}`, length: index + 1 }));
  });
  const output = yield* read(clone, ["ls-remote", "origin", ...candidates.map(({ ref }) => ref)]);
  const existing = new Set(output.split("\n").map((line) => line.split("\t")[1]));
  const found = candidates.findLast(({ ref }) => existing.has(ref));
  return found ?? (yield* noSuchVersion(clone));
});

const resolveName = Effect.fnUntraced(function* (
  clone: Clone,
  parts: readonly string[]
): ReadingRepository<Version> {
  const { ref, length } = yield* findName(clone, parts);
  const local = ref.replace(/^refs\/heads\//, "refs/remotes/origin/");
  const { ok } = yield* clone.git([...FETCH, `${ref}:${local}`]);
  if (!ok) return yield* noSuchVersion(clone);
  const path = parts.slice(length).join("/");
  return { commit: yield* commitAt(clone, local), path, isPublished: true };
});

/**
 * Finds the version in a link. `address` is what follows "/tree/" on GitHub: a branch, tag or
 * commit, and then a path. An empty address means the default branch.
 */
export const resolveVersion = Effect.fnUntraced(function* (
  clone: Clone,
  address: string
): ReadingRepository<Version> {
  const parts = address.split("/").filter(Boolean);
  const [first = DEFAULT_BRANCH, ...rest] = parts;
  if (first === DEFAULT_BRANCH) {
    const commit = yield* commitAt(clone, DEFAULT_BRANCH);
    return { commit, path: rest.join("/"), isPublished: true };
  }
  if (COMMIT.test(first)) return yield* resolveCommit(clone, first, rest.join("/"));
  return yield* resolveName(clone, parts);
});
