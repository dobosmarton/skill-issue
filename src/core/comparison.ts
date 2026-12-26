import { Effect, Result } from "effect";
import type { Subject } from "./assessment.ts";
import { publisherOfRepo } from "./registry.ts";
import type { Publisher, RegistryData } from "./registry.ts";
import { Repositories } from "./repositories.ts";
import type { Match } from "./repository.ts";

/** A place where the original of a skill might be. */
export type Candidate = Readonly<{ slug: string; folder: string }>;

export type Comparison = Readonly<{ slug: string; publisher: Publisher | null; match: Match }>;
export type OfficialComparison = Comparison & Readonly<{ publisher: Publisher }>;

export type Comparisons = Readonly<{
  found: readonly Comparison[];
  /** Repositories that could not be read. The check is then incomplete. */
  unreachable: readonly string[];
}>;

const COMPARE_CONCURRENCY = 3;

export const isOfficial = (comparison: Comparison): comparison is OfficialComparison =>
  comparison.publisher !== null;

/** Compares a skill with what was really published at each candidate. */
export const compareWith = Effect.fnUntraced(function* (
  { files, origin }: Subject,
  registry: RegistryData,
  candidates: readonly Candidate[]
): Effect.fn.Return<Comparisons, never, Repositories> {
  const repositories = yield* Repositories;
  const results = yield* Effect.forEach(
    candidates,
    ({ slug, folder }) =>
      repositories.open(slug).pipe(
        Effect.flatMap((repository) =>
          repository.match(files, folder, slug === origin.repo ? origin.commit : null)
        ),
        Effect.map((match) => ({ slug, publisher: publisherOfRepo(registry, slug), match })),
        Effect.result
      ),
    { concurrency: COMPARE_CONCURRENCY }
  );
  const finished = results.filter(Result.isSuccess).map((result) => result.success);
  return {
    found: finished.flatMap(({ match, ...rest }) => (match === null ? [] : [{ ...rest, match }])),
    unreachable: results.filter(Result.isFailure).map((result) => result.failure.slug),
  };
});
