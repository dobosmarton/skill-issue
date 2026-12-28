import { Effect, Schema } from "effect";
import { HttpClientResponse } from "effect/http";
import { RepositoryUnavailable } from "../../core/errors.ts";
import type { FromRepository, ReadingRepository } from "../../core/errors.ts";
import { answerAbout } from "./github.ts";
import { addressOf } from "./remote.ts";
import type { Remote } from "./remote.ts";

/** Each part is a request of its own, so a hostile repository could use up what GitHub allows. */
const MAX_PARTS = 50;
const PARTS_AT_ONCE = 8;

const Listed = Schema.Struct({
  path: Schema.String,
  mode: Schema.String,
  type: Schema.String,
  sha: Schema.String,
  /** Only files have one. */
  size: Schema.optionalKey(Schema.Finite),
});
export type Listed = typeof Listed.Type;
const List = Schema.Struct({ truncated: Schema.Boolean, tree: Schema.Array(Listed) });
type List = typeof List.Type;

type Depth = Readonly<{ recursive?: "1" }>;

const askForList = (remote: Remote, id: string, urlParams: Depth): FromRepository<List> =>
  remote.github.rest
    .get(`${addressOf(remote)}/trees/${id}`, { urlParams })
    .pipe(Effect.flatMap(HttpClientResponse.schemaBodyJson(List)), answerAbout(remote.slug));

/** What is in a version or a folder, without what is in the folders below it. */
const listTop = (remote: Remote, id: string): FromRepository<List> => askForList(remote, id, {});
const listAll = (remote: Remote, id: string): FromRepository<List> =>
  askForList(remote, id, { recursive: "1" });

const isFolder = ({ type }: Listed): boolean => type === "tree";

/** GitHub cuts off a very long list. Then each folder at the top is asked for by itself. */
const listInParts = Effect.fnUntraced(function* (
  remote: Remote,
  commit: string
): ReadingRepository<readonly Listed[]> {
  const { slug } = remote;
  const tooLong = new RepositoryUnavailable({ slug, reason: "it has too many files to list" });
  const top = yield* listTop(remote, commit);
  if (top.truncated || top.tree.filter(isFolder).length > MAX_PARTS) return yield* tooLong;

  const listFolder = Effect.fnUntraced(function* (
    folder: Listed
  ): ReadingRepository<readonly Listed[]> {
    const { truncated, tree } = yield* listAll(remote, folder.sha);
    if (truncated) return yield* tooLong;
    return tree.map((entry) => ({ ...entry, path: `${folder.path}/${entry.path}` }));
  });
  const parts = yield* Effect.forEach(
    top.tree,
    (entry) => (isFolder(entry) ? listFolder(entry) : Effect.succeed([entry])),
    { concurrency: PARTS_AT_ONCE }
  );
  return parts.flat();
});

/** Every file in one version of a repository. */
export const listFiles = Effect.fnUntraced(function* (
  remote: Remote,
  commit: string
): ReadingRepository<readonly Listed[]> {
  const { truncated, tree } = yield* listAll(remote, commit);
  const listed = truncated ? yield* listInParts(remote, commit) : tree;
  return listed.filter((entry) => !isFolder(entry));
});
