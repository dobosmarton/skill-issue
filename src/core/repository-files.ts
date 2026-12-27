import { posix } from "node:path";
import { Effect } from "effect";
import type { FileSource, ReadFiles, UnreadFile } from "./contents.ts";
import { UnreadableFiles } from "./errors.ts";
import type { RepositoryUnavailable } from "./errors.ts";
import { toFileMap } from "./git.ts";
import type { TreeEntry } from "./git.ts";
import type { ReadBlobs, Repository } from "./repository.ts";
import type { FileMap } from "./skill-files.ts";

type FolderFiles = Readonly<{ files: FileMap; source: FileSource }>;

/** More than nearly any real skill has. The rest is reported as not read. */
const MAX_FILES = 1_000;
const NOT_DOWNLOADED = "could not be downloaded";

const leadsOutside = (link: string, target: string): boolean =>
  target.startsWith("/") || posix.join(posix.dirname(link), target).startsWith("..");

/** A link's content is the path it points to. Files inside the folder are read by themselves. */
const describeLinks = (
  links: readonly TreeEntry[],
  { contents, notDownloaded }: ReadBlobs
): readonly UnreadFile[] =>
  links.flatMap(({ path, id }): readonly UnreadFile[] => {
    if (notDownloaded.has(id)) return [{ path, reason: NOT_DOWNLOADED }];
    return leadsOutside(path, contents.get(id)?.toString("utf8") ?? "/")
      ? [{ path, reason: "a link to something outside this folder" }]
      : [];
  });

type WantedFile = Readonly<{ path: string; blob: string }>;

const pairWithPaths = (
  wanted: readonly WantedFile[],
  { contents, notDownloaded }: ReadBlobs
): ReadFiles => ({
  contents: new Map(
    wanted.flatMap(({ path, blob }): readonly [string, Buffer][] => {
      const content = contents.get(blob);
      return content ? [[path, content]] : [];
    })
  ),
  unread: wanted
    .filter(({ blob }) => !contents.has(blob))
    .map(({ path, blob }) => ({
      path,
      reason: notDownloaded.has(blob) ? NOT_DOWNLOADED : "too large to read",
    })),
});

const readFrom =
  (repository: Repository, files: FileMap): FileSource["read"] =>
  (paths) => {
    const wanted = paths.slice(0, MAX_FILES).map((path) => ({ path, blob: files.get(path) ?? "" }));
    const tooMany = paths
      .slice(MAX_FILES)
      .map((path) => ({ path, reason: "too many files to read" }));
    return repository.readFiles(wanted.map(({ blob }) => blob)).pipe(
      Effect.map((blobs) => pairWithPaths(wanted, blobs)),
      Effect.map(({ contents, unread }) => ({ contents, unread: [...unread, ...tooMany] })),
      Effect.mapError(
        ({ slug, reason }) => new UnreadableFiles({ path: `github.com/${slug}`, reason })
      )
    );
  };

/**
 * Reads one version of a folder from git's own data. Nothing is written to disk, so links in the
 * repository cannot reach files on this computer.
 */
export const readRepositoryFolder = Effect.fnUntraced(function* (
  repository: Repository,
  folder: string,
  commit: string
): Effect.fn.Return<FolderFiles, RepositoryUnavailable> {
  const entries = yield* repository.entries(folder, commit);
  const ofKind = (kind: TreeEntry["kind"]): readonly TreeEntry[] =>
    entries.filter((entry) => entry.kind === kind);
  const links = ofKind("link");
  const targets = yield* repository.readFiles(links.map(({ id }) => id));
  const regular = toFileMap(ofKind("file"));
  return {
    files: toFileMap(entries),
    source: {
      paths: [...regular.keys()],
      read: readFrom(repository, regular),
      unread: [
        ...describeLinks(links, targets),
        ...ofKind("submodule").map(({ path }) => ({ path, reason: "another repository" })),
      ],
    },
  };
});
