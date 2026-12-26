import { Array as Arr, Effect } from "effect";
import { RepositoryUnavailable } from "./errors.ts";
import { fileVersion, parseBatch, parseHistory, parseTree } from "./git.ts";
import type { RunGit } from "./git.ts";
import type { FileMap } from "./skill-files.ts";

export type Match = Readonly<{
  commit: string;
  /** Local files that are missing from, or different in, what was published. */
  different: readonly string[];
  identical: number;
}>;

type FromRepository<A> = Effect.Effect<A, RepositoryUnavailable>;
type ReadingRepository<A> = Effect.fn.Return<A, RepositoryUnavailable>;

export type Repository = Readonly<{
  slug: string;
  files: (folder: string) => FromRepository<FileMap>;
  /** Files that could not be downloaded are left out of the result. */
  readText: (blobs: readonly string[]) => FromRepository<ReadonlyMap<string, string>>;
  /**
   * Finds the published version closest to these files. Null when the folder never existed.
   * `hint` is the commit that the installer recorded.
   */
  match: (files: FileMap, folder: string, hint: string | null) => FromRepository<Match | null>;
}>;

/** A local clone, and git bound to it. */
type Clone = Readonly<{ slug: string; git: RunGit }>;
type Compare = (commit: string) => FromRepository<Match>;

const MAX_VERSIONS = 200;
const FETCH_BATCH = 100;
const LICENSE = /(^|\/)(licen[sc]e|notice)[^/]*$/i;
const EMPTY_BLOB = "e69de29bb2d1d6434b8b29ae775ad8c2e48c5391";

/** "noop" stops git from telling the server we have the commit, which makes it skip these files. */
const FETCH_BLOBS =
  "-c fetch.negotiationAlgorithm=noop fetch -q origin --no-tags --no-write-fetch-head --filter=blob:none --stdin";
const LIST_CHANGES = "log --raw -z --no-abbrev --no-renames --diff-merges=first-parent --format=";

const isExact = (match: Match): boolean => match.different.length === 0;

const describeMatch = (commit: string, files: FileMap, different: readonly string[]): Match => {
  const changed = new Set(different);
  // Shared licences and empty files say nothing about where a skill came from.
  const isTelling = ([path, blob]: readonly [string, string]): boolean =>
    !changed.has(path) && blob !== EMPTY_BLOB && !LICENSE.test(path);
  return { commit, different, identical: [...files].filter(isTelling).length };
};

/** Git failing on a clone we already have means the answer would be wrong, not empty. */
const read = Effect.fnUntraced(function* (
  { slug, git }: Clone,
  args: readonly string[]
): ReadingRepository<string> {
  const { ok, raw } = yield* git(args);
  if (!ok) return yield* new RepositoryUnavailable({ slug, reason: `git ${args[0]} failed` });
  return raw.toString("utf8");
});

const readTree = (clone: Clone, commit: string, folder: string): FromRepository<FileMap> => {
  const scope = folder === "" ? [] : ["--", `${folder}/`];
  return read(clone, ["ls-tree", "-r", "-z", commit, ...scope]).pipe(
    Effect.map((output) => parseTree(output, folder))
  );
};

const readText = Effect.fnUntraced(function* (
  { git }: Clone,
  blobs: readonly string[]
): ReadingRepository<ReadonlyMap<string, string>> {
  const batches = Arr.chunksOf(blobs, FETCH_BATCH);
  yield* Effect.forEach(batches, (batch) => git(FETCH_BLOBS.split(" "), batch.join("\n")), {
    discard: true,
  });
  const { raw } = yield* git(["cat-file", "--batch"], blobs.join("\n"));
  return parseBatch(raw);
});

const compareVersion =
  (clone: Clone, files: FileMap, folder: string): Compare =>
  (commit) =>
    readTree(clone, commit, folder).pipe(
      Effect.map((published) => {
        const isDifferent = (path: string): boolean => published.get(path) !== files.get(path);
        return describeMatch(commit, files, [...files.keys()].filter(isDifferent));
      })
    );

const commitExists = ({ git }: Clone, commit: string): FromRepository<boolean> =>
  git(["cat-file", "-e", `${commit}^{commit}`]).pipe(Effect.map(({ ok }) => ok));

/** Stops reading versions as soon as one matches exactly. */
const findClosest = (
  versions: readonly string[],
  likely: Match,
  compare: Compare
): FromRepository<Match> =>
  Effect.reduce(
    versions,
    () => likely,
    (closest, commit) => {
      if (isExact(closest)) return Effect.succeed(closest);
      const pickCloser = (candidate: Match): Match =>
        candidate.different.length < closest.different.length ? candidate : closest;
      return compare(commit).pipe(Effect.map(pickCloser));
    }
  );

const findMatch = Effect.fnUntraced(function* (
  clone: Clone,
  files: FileMap,
  folder: string,
  hint: string | null
): ReadingRepository<Match | null> {
  const scope = folder === "" ? [] : ["--", folder];
  const compare = compareVersion(clone, files, folder);
  const log = yield* read(clone, ["log", "--format=%H", `--max-count=${MAX_VERSIONS}`, ...scope]);
  const versions = log.split("\n").filter(Boolean);
  const newest = versions[0];
  if (newest === undefined) return null;

  const recorded = hint !== null && (yield* commitExists(clone, hint)) ? hint : null;
  const likely = yield* compare(recorded ?? newest);
  if (isExact(likely)) return likely;

  // One pass over the history shows which files were never published, without opening each version.
  const history = parseHistory(yield* read(clone, [...LIST_CHANGES.split(" "), ...scope]), folder);
  const neverPublished = likely.different.filter(
    (path) => !history.has(fileVersion(path, files.get(path) ?? ""))
  );
  if (neverPublished.length > 0) return describeMatch(likely.commit, files, neverPublished);
  return yield* findClosest(versions, likely, compare);
});

/** Answers questions about a repository from a local clone of it. */
export const openRepository = (slug: string, git: RunGit): Repository => {
  const clone: Clone = { slug, git };
  return {
    slug,
    files: (folder) => readTree(clone, "HEAD", folder),
    readText: (blobs) => readText(clone, blobs),
    match: (files, folder, hint) => findMatch(clone, files, folder, hint),
  };
};
