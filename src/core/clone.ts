import { Effect } from "effect";
import { RepositoryUnavailable } from "./errors.ts";
import type { RunGit } from "./git.ts";

/** A local clone, and git bound to it. */
export type Clone = Readonly<{ slug: string; git: RunGit }>;

export type FromRepository<A> = Effect.Effect<A, RepositoryUnavailable>;
export type ReadingRepository<A> = Effect.fn.Return<A, RepositoryUnavailable>;

/** Git failing on a clone we already have means the answer would be wrong, not empty. */
export const read = Effect.fnUntraced(function* (
  { slug, git }: Clone,
  args: readonly string[]
): ReadingRepository<string> {
  const { ok, raw } = yield* git(args);
  if (!ok) return yield* new RepositoryUnavailable({ slug, reason: `git ${args[0]} failed` });
  return raw.toString("utf8");
});

/**
 * Whether one of the repository's own branches or tags holds this commit. The clone can also have
 * commits from forks, because GitHub serves those under the original repository's name.
 */
export const isPublished = ({ git }: Clone, commit: string): FromRepository<boolean> =>
  git(["for-each-ref", "--count=1", "--format=%(refname)", `--contains=${commit}`]).pipe(
    Effect.map(({ ok, raw }) => ok && raw.length > 0)
  );
