import { Array as Arr, Effect } from "effect";
import { isPublished, read } from "./clone.ts";
import type { Clone, FromRepository, ReadingRepository } from "./clone.ts";
import { RepositoryUnavailable } from "./errors.ts";
import {
  fileVersion,
  NETWORK_RETRY,
  parseBatch,
  parseHistory,
  parseSizes,
  parseTree,
  toFileMap,
} from "./git.ts";
import type { RunGit, TreeEntry } from "./git.ts";
import type { FileMap } from "./skill-files.ts";
import { resolveVersion } from "./versions.ts";
import type { Version } from "./versions.ts";

export type Match = Readonly<{
  commit: string;
  /** Local files that are missing from, or different in, what was published. */
  different: readonly string[];
  identical: number;
}>;

/** What came of reading files. Any that are in neither part are too large. */
export type ReadBlobs = Readonly<{
  contents: ReadonlyMap<string, Buffer>;
  notDownloaded: ReadonlySet<string>;
}>;

export type Repository = Readonly<{
  slug: string;
  /** The version that `address`, the part of a GitHub link after "/tree/", leads to. */
  resolve: (address: string) => FromRepository<Version>;
  /** Everything in a folder. Without a commit, that of the default branch. */
  entries: (folder: string, commit?: string) => FromRepository<readonly TreeEntry[]>;
  readFiles: (blobs: readonly string[]) => FromRepository<ReadBlobs>;
  /**
   * Finds the published version closest to these files. Null when the folder never existed.
   * `hint` is the commit that the installer recorded.
   */
  match: (files: FileMap, folder: string, hint: string | null) => FromRepository<Match | null>;
}>;

type Compare = (commit: string) => FromRepository<Match>;

const MAX_VERSIONS = 200;
const FETCH_BATCH = 100;
/** Instructions and scripts are far smaller. The limits keep a hostile repository out of memory. */
const MAX_FILE_BYTES = 5_000_000;
const MAX_READ_BYTES = 64_000_000;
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

const readTree = (
  clone: Clone,
  commit: string,
  folder: string
): FromRepository<readonly TreeEntry[]> => {
  const scope = folder === "" ? [] : ["--", `${folder}/`];
  return read(clone, ["ls-tree", "-r", "-z", commit, ...scope]).pipe(
    Effect.map((output) => parseTree(output, folder))
  );
};

/** Takes files in the given order for as long as they fit. */
const withinLimits = (
  blobs: readonly string[],
  sizes: ReadonlyMap<string, number>
): readonly string[] => {
  const [, chosen] = Arr.mapAccum(blobs, 0, (used, blob) => {
    const size = sizes.get(blob) ?? Infinity;
    const fits = size <= MAX_FILE_BYTES && used + size <= MAX_READ_BYTES;
    return fits ? [used + size, [blob]] : [used, []];
  });
  return chosen.flat();
};

const download = Effect.fnUntraced(function* (
  { slug, git }: Clone,
  blobs: readonly string[]
): ReadingRepository<void> {
  const { ok } = yield* git(FETCH_BLOBS.split(" "), blobs.join("\n"));
  if (!ok) return yield* new RepositoryUnavailable({ slug, reason: "its files are unavailable" });
}, Effect.retry(NETWORK_RETRY));

const readFiles = Effect.fnUntraced(function* (
  clone: Clone,
  wanted: readonly string[]
): ReadingRepository<ReadBlobs> {
  const { git } = clone;
  const blobs = [...new Set(wanted)];
  // A failure is not the end: some files may be here already. The others are reported below.
  yield* Effect.forEach(Arr.chunksOf(blobs, FETCH_BATCH), (batch) => download(clone, batch), {
    discard: true,
  }).pipe(Effect.ignore);
  const listed = yield* git(["cat-file", "--batch-check"], blobs.join("\n"));
  const sizes = parseSizes(listed.raw.toString("latin1"));
  const { raw } = yield* git(["cat-file", "--batch"], withinLimits(blobs, sizes).join("\n"));
  return {
    contents: parseBatch(raw),
    notDownloaded: new Set(blobs.filter((blob) => !sizes.has(blob))),
  };
});

const compareVersion =
  (clone: Clone, files: FileMap, folder: string): Compare =>
  (commit) =>
    readTree(clone, commit, folder).pipe(
      Effect.map(toFileMap),
      Effect.map((published) => {
        const isDifferent = (path: string): boolean => published.get(path) !== files.get(path);
        return describeMatch(commit, files, [...files.keys()].filter(isDifferent));
      })
    );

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
  const recorded = hint !== null && (yield* isPublished(clone, hint)) ? hint : null;
  // The recorded version can be on another branch than the default one.
  const range = recorded === null ? scope : [recorded, "HEAD", ...scope];
  const log = yield* read(clone, ["log", "--format=%H", `--max-count=${MAX_VERSIONS}`, ...range]);
  const versions = log.split("\n").filter(Boolean);
  const newest = versions[0];
  if (newest === undefined) return null;

  const likely = yield* compare(recorded ?? newest);
  if (isExact(likely)) return likely;

  // One pass over the history shows which files were never published, without opening each version.
  const history = parseHistory(yield* read(clone, [...LIST_CHANGES.split(" "), ...range]), folder);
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
    resolve: (address) => resolveVersion(clone, address),
    entries: (folder, commit = "HEAD") => readTree(clone, commit, folder),
    readFiles: (blobs) => readFiles(clone, blobs),
    match: (files, folder, hint) => findMatch(clone, files, folder, hint),
  };
};
