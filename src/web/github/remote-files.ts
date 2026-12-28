import { Effect } from "effect";
import type { FromRepository } from "../../core/errors.ts";
import { kindOf, pathInside } from "../../core/git.ts";
import type { TreeEntry } from "../../core/git.ts";
import { withinLimits } from "../../core/repository.ts";
import type { ReadBlobs, RepositorySource } from "../../core/repository.ts";
import { gitBlobId } from "../../core/skill-files.ts";
import { answerAbout } from "./github.ts";
import { rememberAnswers } from "./remember.ts";
import { listFiles } from "./remote-lists.ts";
import type { Listed } from "./remote-lists.ts";
import { addressOf } from "./remote.ts";
import type { Remote } from "./remote.ts";

/** Each of these is a request of its own, so a hostile skill could use up what GitHub allows. */
const MAX_DOWNLOADS = 50;
const DOWNLOADS_AT_ONCE = 8;
/** The list of a large repository takes much memory, and a check needs only one or two. */
const MAX_LISTS = 4;

/** GitHub cuts off long texts and changes bytes that are not text. Those do not count as read. */
const exactly =
  (id: string) =>
  (content: Buffer): Buffer | undefined =>
    gitBlobId(content) === id ? content : undefined;

const readText = ({ slug, name, github }: Remote, id: string): FromRepository<Buffer | undefined> =>
  github.fileText({ ...name, id }).pipe(
    Effect.map(({ repository }) => exactly(id)(Buffer.from(repository?.object?.text ?? ""))),
    answerAbout(slug)
  );

const download = (remote: Remote, id: string): FromRepository<Buffer | undefined> =>
  remote.github.rest
    .get(`${addressOf(remote)}/blobs/${id}`, { accept: "application/vnd.github.raw+json" })
    .pipe(
      Effect.flatMap((response) => response.arrayBuffer),
      Effect.map((bytes) => exactly(id)(Buffer.from(bytes))),
      answerAbout(remote.slug)
    );

/** What could be read about each file. Files for which that failed are left out. */
const readEach = <A>(
  ids: readonly string[],
  read: (id: string) => FromRepository<A | undefined>,
  concurrency: number | "unbounded"
): Effect.Effect<ReadonlyMap<string, A>> =>
  Effect.forEach(
    ids,
    (id) =>
      read(id).pipe(
        Effect.orElseSucceed(() => undefined),
        Effect.map((answer): readonly [string, A][] => (answer === undefined ? [] : [[id, answer]]))
      ),
    { concurrency }
  ).pipe(Effect.map((found) => new Map(found.flat())));

/**
 * Reads files as text, many at once. What is not text is downloaded by itself. `sizes` has those of
 * all files that were listed, and no others can be asked for.
 */
const readFiles = Effect.fnUntraced(function* (
  remote: Remote,
  sizes: ReadonlyMap<string, number>,
  wanted: readonly string[]
): Effect.fn.Return<ReadBlobs> {
  const ids = [...new Set(wanted)];
  const chosen = new Set(withinLimits(ids, sizes));
  const texts = yield* readEach([...chosen], (id) => readText(remote, id), "unbounded");
  const others = [...chosen].filter((id) => !texts.has(id)).slice(0, MAX_DOWNLOADS);
  const downloads = yield* readEach(others, (id) => download(remote, id), DOWNLOADS_AT_ONCE);

  const contents = new Map([...texts, ...downloads]);
  const isTooLarge = (id: string): boolean => sizes.has(id) && !chosen.has(id);
  return {
    contents,
    notDownloaded: new Set(ids.filter((id) => !contents.has(id) && !isTooLarge(id))),
  };
});

/** What is in a folder, with paths that start inside it. */
const entriesIn = (folder: string, listed: readonly Listed[]): readonly TreeEntry[] =>
  listed
    .filter(({ path }) => folder === "" || path.startsWith(`${folder}/`))
    .map(({ path, mode, sha }) => ({
      path: pathInside(folder, path),
      id: sha,
      kind: kindOf(mode),
    }));

/** Looks up and reads a repository's files. */
export const filesOf = Effect.fnUntraced(function* (
  remote: Remote
): Effect.fn.Return<Pick<RepositorySource, "entries" | "readFiles">> {
  const sizes = new Map<string, number>();
  const rememberSizes = (listed: readonly Listed[]): Effect.Effect<void> =>
    Effect.sync(() =>
      listed.forEach(({ sha, size }) => size !== undefined && sizes.set(sha, size))
    );
  const list = yield* rememberAnswers(MAX_LISTS, (commit: string) =>
    listFiles(remote, commit).pipe(Effect.tap(rememberSizes))
  );
  return {
    entries: (folder, commit = remote.newest) =>
      list(commit).pipe(Effect.map((listed) => entriesIn(folder, listed))),
    readFiles: (ids) => readFiles(remote, sizes, ids),
  };
});
