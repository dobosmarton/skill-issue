import { Effect, Ref, Stream } from "effect";
import { GraphQLClient } from "effect/graphql";
import { fileVersion, MAX_VERSIONS } from "../../core/closest-version.ts";
import type { History } from "../../core/closest-version.ts";
import { RepositoryUnavailable } from "../../core/errors.ts";
import type { FromRepository, ReadingRepository } from "../../core/errors.ts";
import type { FileMap } from "../../core/skill-files.ts";
import { answerAbout } from "./github.ts";
import type { FolderEntry } from "./questions.ts";
import { rememberAnswers } from "./remember.ts";
import type { Remote } from "./remote.ts";
import { versionsOf } from "./remote-versions.ts";

/** What is in a folder, by name. */
type Folder = ReadonlyMap<string, FolderEntry>;
type ReadFolder = (at: string) => FromRepository<Folder>;
/** One version of a folder and everything that came before it. */
type Line = Readonly<{ from: string; folder: string }>;

/** Several times what any known skill needs. A hostile repository could have far more. */
const MAX_FOLDERS = 5_000;
const MAX_LINES = 100;
const NO_FILES: FileMap = new Map();

/** `at` is the id of a folder, or a version and a path with a colon in between. */
const readFolder = ({ slug, name, github }: Remote, at: string): FromRepository<Folder> =>
  github.folder({ ...name, at }).pipe(
    Effect.map(({ repository }) => {
      const entries = repository?.object?.entries ?? [];
      return new Map(entries.map((entry) => [entry.name, entry]));
    }),
    answerAbout(slug)
  );

/** Opens no more than `MAX_FOLDERS` folders of a repository, and each of them only once. */
const folderReader = Effect.fnUntraced(function* (remote: Remote): Effect.fn.Return<ReadFolder> {
  const opened = yield* Ref.make(0);
  return yield* rememberAnswers(MAX_FOLDERS, (at: string) =>
    Ref.updateAndGet(opened, (count) => count + 1).pipe(
      Effect.flatMap((count) => {
        const reason = "its history is too large to compare with";
        return count > MAX_FOLDERS
          ? Effect.fail(new RepositoryUnavailable({ slug: remote.slug, reason }))
          : readFolder(remote, at);
      })
    )
  );
});

const readVersions = (
  { slug, name, github }: Remote,
  { from, folder }: Line
): FromRepository<readonly string[]> =>
  GraphQLClient.items(github.ask.History, {
    variables: { ...name, from, path: folder === "" ? null : folder },
    connection: ({ repository }) => repository?.object?.history,
  }).pipe(
    Stream.take(MAX_VERSIONS),
    Stream.runCollect,
    Effect.map((versions) => versions.flatMap((version) => (version ? [version.oid] : []))),
    answerAbout(slug)
  );

const firstPart = (path: string): string => path.split("/", 1)[0] ?? "";

/** Finds these files in a folder. Other folders in it are only opened when a path leads there. */
const findFiles = Effect.fnUntraced(function* (
  read: ReadFolder,
  at: string,
  paths: readonly string[]
): ReadingRepository<FileMap> {
  const folder = yield* read(at);
  const findIn = (name: string, inside: readonly string[]): FromRepository<FileMap> => {
    const entry = folder.get(name);
    if (entry?.type === "blob" && inside.includes(name)) {
      return Effect.succeed(new Map([[name, entry.oid]]));
    }
    if (entry?.type !== "tree") return Effect.succeed(NO_FILES);
    const deeper = inside.map((path) => path.slice(name.length + 1)).filter(Boolean);
    return findFiles(read, entry.oid, deeper).pipe(
      Effect.map((files) => new Map([...files].map(([path, id]) => [`${name}/${path}`, id])))
    );
  };
  const found = yield* Effect.forEach(
    Map.groupBy(paths, firstPart),
    ([name, inside]) => findIn(name, inside),
    { concurrency: "unbounded" }
  );
  return new Map(found.flatMap((files) => [...files]));
});

/** Looks up what folders of a repository looked like over time. */
export const historiesOf = Effect.fnUntraced(function* (
  remote: Remote
): Effect.fn.Return<(folder: string) => History> {
  const { locate } = versionsOf(remote);
  const readFrom = yield* rememberAnswers(MAX_LINES, (line: Line) => readVersions(remote, line));
  const read = yield* folderReader(remote);

  return (folder) => {
    const files: History["files"] = (commit, paths) =>
      findFiles(read, `${commit}:${folder}`, paths);
    const versions: History["versions"] = (recorded) =>
      Effect.forEach(
        recorded === null ? [remote.newest] : [recorded, remote.newest],
        (from) => readFrom({ from, folder }),
        { concurrency: 2 }
      ).pipe(Effect.map((found) => [...new Set(found.flat())]));
    return {
      isPublished: (commit) =>
        locate(commit).pipe(Effect.map((whereabouts) => whereabouts === "published")),
      files,
      versions,
      everPublished: (recorded, paths) =>
        versions(recorded).pipe(
          Effect.flatMap(
            Effect.forEach((commit) => files(commit, paths), { concurrency: "unbounded" })
          ),
          Effect.map(
            (all) =>
              new Set(all.flatMap((one) => [...one].map(([path, id]) => fileVersion(path, id))))
          )
        ),
    };
  };
});
