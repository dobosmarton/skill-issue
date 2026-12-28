import { Effect } from "effect";
import type { FromRepository, ReadingRepository } from "./errors.ts";
import type { FileMap } from "./skill-files.ts";

export type Match = Readonly<{
  commit: string;
  /** Local files that are missing from, or different in, what was published. */
  different: readonly string[];
  identical: number;
}>;

/** What one folder of a repository looked like over time. */
export type History = Readonly<{
  /** Whether the repository published this commit itself. */
  isPublished: (commit: string) => FromRepository<boolean>;
  /**
   * The versions that changed the folder, newest first. `recorded` is a published commit that may
   * be on another branch than the default one: what led to it counts too.
   */
  versions: (recorded: string | null) => FromRepository<readonly string[]>;
  /** What one version has at these paths. It may hold other files as well. */
  files: (commit: string, paths: readonly string[]) => FromRepository<FileMap>;
  /** Every `fileVersion` that was ever published at these paths. It may hold others as well. */
  everPublished: (
    recorded: string | null,
    paths: readonly string[]
  ) => FromRepository<ReadonlySet<string>>;
}>;

type Compare = (commit: string) => FromRepository<Match>;

/** This many versions of a folder are looked at. */
export const MAX_VERSIONS = 200;
const LICENSE = /(^|\/)(licen[sc]e|notice)[^/]*$/i;
const EMPTY_BLOB = "e69de29bb2d1d6434b8b29ae775ad8c2e48c5391";

/** One version of one file. */
export const fileVersion = (path: string, blob: string): string => `${blob} ${path}`;

const isExact = (match: Match): boolean => match.different.length === 0;

const describeMatch = (commit: string, files: FileMap, different: readonly string[]): Match => {
  const changed = new Set(different);
  // Shared licences and empty files say nothing about where a skill came from.
  const isTelling = ([path, blob]: readonly [string, string]): boolean =>
    !changed.has(path) && blob !== EMPTY_BLOB && !LICENSE.test(path);
  return { commit, different, identical: [...files].filter(isTelling).length };
};

const compareVersion =
  (history: History, files: FileMap): Compare =>
  (commit) => {
    const paths = [...files.keys()];
    return history.files(commit, paths).pipe(
      Effect.map((published) => {
        const isDifferent = (path: string): boolean => published.get(path) !== files.get(path);
        return describeMatch(commit, files, paths.filter(isDifferent));
      })
    );
  };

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

/**
 * Finds the published version closest to these files. Null when the folder never existed. `hint` is
 * the commit that the installer recorded.
 */
export const findMatch = Effect.fnUntraced(function* (
  history: History,
  files: FileMap,
  hint: string | null
): ReadingRepository<Match | null> {
  const compare = compareVersion(history, files);
  const recorded = hint !== null && (yield* history.isPublished(hint)) ? hint : null;
  const versions = yield* history.versions(recorded);
  const newest = versions[0];
  if (newest === undefined) return null;

  const likely = yield* compare(recorded ?? newest);
  if (isExact(likely)) return likely;

  // This shows which files were never published, without comparing each version.
  const published = yield* history.everPublished(recorded, [...files.keys()]);
  const neverPublished = likely.different.filter(
    (path) => !published.has(fileVersion(path, files.get(path) ?? ""))
  );
  if (neverPublished.length > 0) return describeMatch(likely.commit, files, neverPublished);
  return yield* findClosest(versions, likely, compare);
});
