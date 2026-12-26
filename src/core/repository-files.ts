import { posix } from "node:path";
import { Effect } from "effect";
import type { FileSource, UnreadFile } from "./contents.ts";
import { UnreadableFiles } from "./errors.ts";
import type { RepositoryUnavailable } from "./errors.ts";
import { toFileMap } from "./git.ts";
import type { TreeEntry } from "./git.ts";
import type { Repository } from "./repository.ts";
import type { FileMap } from "./skill-files.ts";

type FolderFiles = Readonly<{ files: FileMap; source: FileSource }>;

/** More than any real skill has. The rest is reported as not reviewed. */
const MAX_FILES = 1_000;

const leadsOutside = (link: string, target: string): boolean =>
  target.startsWith("/") || posix.join(posix.dirname(link), target).startsWith("..");

/** A link's content is the path it points to. Files inside the folder are read by themselves. */
const describeLinks = (
  links: readonly TreeEntry[],
  targets: ReadonlyMap<string, Buffer>
): readonly UnreadFile[] =>
  links
    .filter(({ path, id }) => leadsOutside(path, targets.get(id)?.toString("utf8") ?? "/"))
    .map(({ path }) => ({ path, reason: "a link to something outside this folder" }));

const readFrom =
  (repository: Repository, files: FileMap): FileSource["read"] =>
  (paths) => {
    const wanted = paths.slice(0, MAX_FILES).map((path): [string, string] => {
      return [path, files.get(path) ?? ""];
    });
    return repository.readFiles(wanted.map(([, blob]) => blob)).pipe(
      Effect.map(
        (contents) =>
          new Map(
            wanted.flatMap(([path, blob]): readonly [string, Buffer][] => {
              const content = contents.get(blob);
              return content ? [[path, content]] : [];
            })
          )
      ),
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
