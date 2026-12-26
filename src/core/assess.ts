import { Effect } from "effect";
import type { Assessment, Subject } from "./assessment.ts";
import { findClaims } from "./claims.ts";
import { compareWith, isOfficial } from "./comparison.ts";
import type { Candidate, Comparisons, OfficialComparison } from "./comparison.ts";
import { explainMismatch } from "./mismatch.ts";
import { publisherOfRepo, Registry } from "./registry.ts";
import type { Publisher, RegistryData } from "./registry.ts";
import type { Repositories } from "./repositories.ts";

const MAX_CANDIDATES = 6;

const withoutDuplicates = (candidates: readonly Candidate[]): readonly Candidate[] => {
  const keyed = candidates.map((candidate): [string, Candidate] => [
    `${candidate.slug.toLowerCase()}:${candidate.folder}`,
    candidate,
  ]);
  return [...new Map(keyed).values()];
};

/** Official skills with one of these names. Those of the companies being claimed come first. */
const findNamesakes = (
  registry: RegistryData,
  names: readonly string[],
  claimed: ReadonlySet<Publisher>
): readonly Candidate[] => {
  const namesakes = names
    .flatMap((name) => registry.officialSkills.get(name.toLowerCase()) ?? [])
    .map(({ repo, folder }) => ({ slug: repo, folder }));
  const isClaimed = ({ slug }: Candidate): boolean => {
    const publisher = publisherOfRepo(registry, slug);
    return publisher !== null && claimed.has(publisher);
  };
  return namesakes.toSorted((a, b) => Number(isClaimed(b)) - Number(isClaimed(a)));
};

const findExactMatch = ({ found }: Comparisons): OfficialComparison | undefined =>
  found.filter(isOfficial).find(({ match }) => match.different.length === 0);

const verified = (name: string, { slug, publisher, match }: OfficialComparison): Assessment => ({
  verdict: "verified",
  headline: `${name} is published by ${publisher.name}.`,
  details: [`Every file matches github.com/${slug} at ${match.commit.slice(0, 8)}.`],
  publisher: publisher.name,
});

/** Decides who published a skill by comparing its files with what was really published. */
export const assess = Effect.fnUntraced(function* (
  subject: Subject
): Effect.fn.Return<Assessment, never, Registry | Repositories> {
  const registry = yield* Registry;
  const { name, origin } = subject;
  const claims = subject.self.flatMap((self) => findClaims(registry, self));

  // The recorded source settles most checks alone, so nothing else is downloaded for those.
  const recorded = origin.repo ? [{ slug: origin.repo, folder: origin.folder ?? "" }] : [];
  const atSource = yield* compareWith(subject, registry, recorded);
  const matchAtSource = findExactMatch(atSource);
  if (matchAtSource) return verified(name, matchAtSource);

  const names = [...new Set([name, ...subject.aliases])];
  const claimed = new Set(claims.map((claim) => claim.publisher));
  const candidates = withoutDuplicates([...recorded, ...findNamesakes(registry, names, claimed)]);
  const others = candidates.slice(recorded.length, MAX_CANDIDATES);
  const elsewhere = yield* compareWith(subject, registry, others);
  const matchElsewhere = findExactMatch(elsewhere);
  if (matchElsewhere) return verified(name, matchElsewhere);

  return explainMismatch(subject, registry, claims, {
    found: [...atSource.found, ...elsewhere.found],
    unreachable: [...atSource.unreachable, ...elsewhere.unreachable],
  });
});
