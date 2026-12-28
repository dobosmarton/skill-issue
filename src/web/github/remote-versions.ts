import { Effect, Stream } from "effect";
import { GraphQLClient } from "effect/graphql";
import { RepositoryUnavailable } from "../../core/errors.ts";
import type { FromRepository, ReadingRepository } from "../../core/errors.ts";
import type { VersionLookup, Whereabouts } from "../../core/versions.ts";
import { answerAbout } from "./github.ts";
import type { Remote } from "./remote.ts";

type Comparison = Readonly<{ aheadBy: number }> | null | undefined;
type NamedCommit = Readonly<{ ref: string; commit: string }>;

const BRANCHES_AND_TAGS = ["refs/heads/", "refs/tags/"];
/** Each page has 100 branches or tags. */
const MAX_PAGES = 5;

const isHeld = (comparison: Comparison): boolean => comparison?.aheadBy === 0;

/** Null when there are too many branches or tags to look at all of them. */
const isHeldByOneOf = (
  { slug, name, github }: Remote,
  commit: string,
  prefix: string
): FromRepository<boolean | null> =>
  GraphQLClient.pages(github.ask.AheadOfRefs, {
    variables: { ...name, prefix, commit },
    connection: ({ repository }) => repository?.refs,
  }).pipe(
    Stream.map(({ pageInfo, nodes }) => ({
      isFound: (nodes ?? []).some((ref) => isHeld(ref?.compare)),
      hasMore: pageInfo.hasNextPage,
    })),
    Stream.take(MAX_PAGES),
    Stream.takeUntil(({ isFound }) => isFound),
    Stream.runCollect,
    Effect.map((pages) => {
      const last = pages.at(-1);
      if (last?.isFound) return true;
      return last?.hasMore ? null : false;
    }),
    answerAbout(slug)
  );

const locate = Effect.fnUntraced(function* (
  remote: Remote,
  commit: string
): ReadingRepository<Whereabouts> {
  const { slug, name, newest, github } = remote;
  if (commit === newest) return "published";
  // Comparing with a version that does not exist would only give an error.
  const kind = yield* github.ask.Kind({ ...name, id: commit }).pipe(answerAbout(slug));
  if (kind.repository?.object?.__typename !== "Commit") return "missing";
  const { repository } = yield* github.ask
    .AheadOfDefault({ ...name, commit })
    .pipe(answerAbout(slug));
  if (isHeld(repository?.defaultBranchRef?.compare)) return "published";

  const held = yield* Effect.forEach(
    BRANCHES_AND_TAGS,
    (prefix) => isHeldByOneOf(remote, commit, prefix),
    { concurrency: BRANCHES_AND_TAGS.length }
  );
  if (held.includes(true)) return "published";
  if (!held.includes(null)) return "elsewhere";
  const reason = "it has too many branches and tags to look for this version in";
  return yield* new RepositoryUnavailable({ slug, reason });
});

const commitAt = (
  { slug, name, github }: Remote,
  ref: string
): FromRepository<NamedCommit | null> =>
  github.ref({ ...name, ref }).pipe(
    Effect.map(({ repository }) => {
      const target = repository?.ref?.target;
      const commit = [target, target?.target].find((one) => one?.__typename === "Commit");
      return commit ? { ref, commit: commit.oid } : null;
    }),
    answerAbout(slug)
  );

/** Looks up a repository's versions on GitHub. */
export const versionsOf = (remote: Remote): VersionLookup => ({
  newest: Effect.succeed(remote.newest),
  locate: (commit) => locate(remote, commit),
  findFirst: (refs) =>
    Effect.forEach(refs, (ref) => commitAt(remote, ref), { concurrency: "unbounded" }).pipe(
      Effect.map((found) => found.find((one) => one !== null) ?? null)
    ),
});
