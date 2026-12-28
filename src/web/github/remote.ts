import { Effect } from "effect";
import { RepositoryUnavailable } from "../../core/errors.ts";
import type { ReadingRepository } from "../../core/errors.ts";
import { answerAbout, notThere } from "./github.ts";
import type { Github } from "./github.ts";

/** One public repository on GitHub. */
export type Remote = Readonly<{
  slug: string;
  /** What it is called now. A repository that has moved also answers to its old name. */
  name: Readonly<{ owner: string; name: string }>;
  /** The newest version of the default branch. */
  newest: string;
  github: Github;
}>;

/** Where GitHub's API has the files of a repository. */
export const addressOf = ({ name: { owner, name } }: Remote): string =>
  `/repos/${owner}/${name}/git`;

/** Finds a repository. A private one is refused, even when the token may read it. */
export const findRemote = Effect.fnUntraced(function* (
  github: Github,
  slug: string
): ReadingRepository<Remote> {
  const [owner = "", name = ""] = slug.split("/");
  const { repository } = yield* github.ask.Overview({ owner, name }).pipe(answerAbout(slug));
  if (repository === null || repository.isPrivate) return yield* notThere(slug);
  const newest = repository.defaultBranchRef?.target?.oid;
  if (newest === undefined) {
    return yield* new RepositoryUnavailable({ slug, reason: "it is empty" });
  }
  return {
    slug,
    name: { owner: repository.owner.login, name: repository.name },
    newest,
    github,
  };
});
