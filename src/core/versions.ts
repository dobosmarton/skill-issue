import { Effect } from "effect";
import { RepositoryUnavailable } from "./errors.ts";
import type { FromRepository, ReadingRepository } from "./errors.ts";

/** The version of a repository that a link leads to. */
export type Version = Readonly<{
  commit: string;
  /** The folder or file in the link, "" for the whole repository. */
  path: string;
  /** False when none of the repository's branches or tags holds it: it may come from a fork. */
  isPublished: boolean;
}>;

/**
 * Whether one of the repository's own branches or tags holds a commit. GitHub also has commits from
 * forks under the original repository's name: those are "elsewhere".
 */
export type Whereabouts = "published" | "elsewhere" | "missing";

/** Where a repository's versions are looked up. */
export type VersionLookup = Readonly<{
  /** The newest version of the default branch. */
  newest: FromRepository<string>;
  locate: (commit: string) => FromRepository<Whereabouts>;
  /** The first of these branches and tags that exists, and the commit it leads to. */
  findFirst: (
    refs: readonly string[]
  ) => FromRepository<Readonly<{ ref: string; commit: string }> | null>;
}>;

const COMMIT = /^[0-9a-f]{40}$/;
const DEFAULT_BRANCH = "HEAD";
/** Branch names can contain slashes, so this many beginnings of the path are tried. */
const MAX_NAME_PARTS = 8;

const noSuchVersion = (slug: string): RepositoryUnavailable =>
  new RepositoryUnavailable({ slug, reason: "it has no such branch, tag or version" });

/** The longest name comes first. A branch wins from a tag with the same name. */
const namesIn = (parts: readonly string[]): readonly Readonly<{ ref: string; length: number }>[] =>
  parts
    .slice(0, MAX_NAME_PARTS)
    .flatMap((_, index) => {
      const name = parts.slice(0, index + 1).join("/");
      return ["tags", "heads"].map((kind) => ({ ref: `refs/${kind}/${name}`, length: index + 1 }));
    })
    .toReversed();

/**
 * Finds the version in a link. `address` is what follows "/tree/" on GitHub: a branch, tag or
 * commit, and then a path. An empty address means the default branch.
 */
export const resolveVersion = Effect.fnUntraced(function* (
  slug: string,
  { newest, locate, findFirst }: VersionLookup,
  address: string
): ReadingRepository<Version> {
  const parts = address.split("/").filter(Boolean);
  const pathAfter = (length: number): string => parts.slice(length).join("/");
  const [first = DEFAULT_BRANCH] = parts;
  if (first === DEFAULT_BRANCH) {
    return { commit: yield* newest, path: pathAfter(1), isPublished: true };
  }
  if (COMMIT.test(first)) {
    const whereabouts = yield* locate(first);
    if (whereabouts === "missing") return yield* noSuchVersion(slug);
    return { commit: first, path: pathAfter(1), isPublished: whereabouts === "published" };
  }
  const names = namesIn(parts);
  const found = yield* findFirst(names.map(({ ref }) => ref));
  const name = names.find(({ ref }) => ref === found?.ref);
  if (found === null || name === undefined) return yield* noSuchVersion(slug);
  return { commit: found.commit, path: pathAfter(name.length), isPublished: true };
});
