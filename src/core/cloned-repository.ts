import { Array as Arr, Effect } from "effect";
import { isPublished, read } from "./clone.ts";
import type { Clone } from "./clone.ts";
import { MAX_VERSIONS } from "./closest-version.ts";
import type { History } from "./closest-version.ts";
import { RepositoryUnavailable } from "./errors.ts";
import type { FromRepository, ReadingRepository } from "./errors.ts";
import {
  NETWORK_RETRY,
  parseBatch,
  parseHistory,
  parseSizes,
  parseTree,
  toFileMap,
} from "./git.ts";
import type { RunGit, TreeEntry } from "./git.ts";
import { withinLimits } from "./repository.ts";
import type { ReadBlobs, RepositorySource } from "./repository.ts";
import type { VersionLookup, Whereabouts } from "./versions.ts";

const NEWEST = "HEAD";
const FETCH = "fetch -q --force --no-tags --no-write-fetch-head --filter=blob:none origin".split(
  " "
);
const ALL_BRANCHES_AND_TAGS = ["refs/heads/*:refs/remotes/origin/*", "refs/tags/*:refs/tags/*"];

const FETCH_BATCH = 100;
/** "noop" stops git from telling the server we have the commit, which makes it skip these files. */
const FETCH_BLOBS =
  "-c fetch.negotiationAlgorithm=noop fetch -q origin --no-tags --no-write-fetch-head --filter=blob:none --stdin";
const LIST_CHANGES = "log --raw -z --no-abbrev --no-renames --diff-merges=first-parent --format=";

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

const commitAt = (clone: Clone, ref: string): FromRepository<string> =>
  read(clone, ["rev-parse", "--verify", `${ref}^{commit}`]).pipe(
    Effect.map((output) => output.trim())
  );

const locate = Effect.fnUntraced(function* (
  clone: Clone,
  commit: string
): ReadingRepository<Whereabouts> {
  if (yield* isPublished(clone, commit)) return "published";
  yield* clone.git([...FETCH, ...ALL_BRANCHES_AND_TAGS]);
  if (yield* isPublished(clone, commit)) return "published";
  const { ok } = yield* clone.git([...FETCH, commit]);
  return ok ? "elsewhere" : "missing";
});

const findFirst = Effect.fnUntraced(function* (
  clone: Clone,
  refs: readonly string[]
): ReadingRepository<Readonly<{ ref: string; commit: string }> | null> {
  const output = yield* read(clone, ["ls-remote", "origin", ...refs]);
  const existing = new Set(output.split("\n").map((line) => line.split("\t")[1]));
  const ref = refs.find((one) => existing.has(one));
  if (ref === undefined) return null;
  const local = ref.replace(/^refs\/heads\//, "refs/remotes/origin/");
  const { ok } = yield* clone.git([...FETCH, `${ref}:${local}`]);
  return ok ? { ref, commit: yield* commitAt(clone, local) } : null;
});

const versionsOf = (clone: Clone): VersionLookup => ({
  newest: commitAt(clone, NEWEST),
  locate: (commit) => locate(clone, commit),
  findFirst: (refs) => findFirst(clone, refs),
});

const historyOf = (clone: Clone, folder: string): History => {
  const scope = folder === "" ? [] : ["--", folder];
  const rangeTo = (recorded: string | null): readonly string[] =>
    recorded === null ? scope : [recorded, NEWEST, ...scope];
  return {
    isPublished: (commit) => isPublished(clone, commit),
    versions: (recorded) =>
      read(clone, ["log", "--format=%H", `--max-count=${MAX_VERSIONS}`, ...rangeTo(recorded)]).pipe(
        Effect.map((log) => log.split("\n").filter(Boolean))
      ),
    files: (commit) => readTree(clone, commit, folder).pipe(Effect.map(toFileMap)),
    everPublished: (recorded) =>
      read(clone, [...LIST_CHANGES.split(" "), ...rangeTo(recorded)]).pipe(
        Effect.map((log) => parseHistory(log, folder))
      ),
  };
};

/** Reads a repository from a local clone of it. */
export const clonedRepository = (slug: string, git: RunGit): RepositorySource => {
  const clone: Clone = { slug, git };
  return {
    slug,
    entries: (folder, commit = NEWEST) => readTree(clone, commit, folder),
    readFiles: (blobs) => readFiles(clone, blobs),
    versions: versionsOf(clone),
    history: (folder) => historyOf(clone, folder),
  };
};
