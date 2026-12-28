import { Array as Arr } from "effect";
import { findMatch } from "./closest-version.ts";
import type { History, Match } from "./closest-version.ts";
import type { FromRepository } from "./errors.ts";
import type { TreeEntry } from "./git.ts";
import type { FileMap } from "./skill-files.ts";
import { resolveVersion } from "./versions.ts";
import type { Version, VersionLookup } from "./versions.ts";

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
  /** Reads files that `entries` has listed. */
  readFiles: (blobs: readonly string[]) => FromRepository<ReadBlobs>;
  /**
   * Finds the published version closest to these files. Null when the folder never existed.
   * `hint` is the commit that the installer recorded.
   */
  match: (files: FileMap, folder: string, hint: string | null) => FromRepository<Match | null>;
}>;

/** What a repository holds, wherever that is read from. */
export type RepositorySource = Pick<Repository, "slug" | "entries" | "readFiles"> &
  Readonly<{ versions: VersionLookup; history: (folder: string) => History }>;

/** Instructions and scripts are far smaller. The limits keep a hostile repository out of memory. */
const MAX_FILE_BYTES = 5_000_000;
const MAX_READ_BYTES = 64_000_000;

/** Takes files in the given order for as long as they fit. */
export const withinLimits = (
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

/** Answers questions about a repository. */
export const openRepository = ({
  slug,
  entries,
  readFiles,
  versions,
  history,
}: RepositorySource): Repository => ({
  slug,
  entries,
  readFiles,
  resolve: (address) => resolveVersion(slug, versions, address),
  match: (files, folder, hint) => findMatch(history(folder), files, hint),
});
