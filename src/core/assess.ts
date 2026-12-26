import { Effect } from "effect";
import { Accounts, relationTo } from "./accounts.ts";
import type { Account } from "./accounts.ts";
import type { Assessment, Subject } from "./assessment.ts";
import { findClaims, findMentions } from "./claims.ts";
import { compareWith, isOfficial } from "./comparison.ts";
import type { Candidate, Comparisons, OfficialComparison } from "./comparison.ts";
import { explainMismatch } from "./mismatch.ts";
import type { Identity } from "./mismatch.ts";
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

/** For a source that is not on the list, but that GitHub has proven to be a company's own. */
const creditTo = (publisher: Publisher | null, { found, ...rest }: Comparisons): Comparisons => ({
  ...rest,
  found: found.map((comparison) => ({ ...comparison, publisher })),
});

const verified = (name: string, { slug, publisher, match }: OfficialComparison): Assessment => ({
  verdict: "verified",
  headline: `${name} is published by ${publisher.name}.`,
  details: [`Every file matches github.com/${slug} at ${match.commit.slice(0, 8)}.`],
  publisher: publisher.name,
});

/** The owner of the source, or null when GitHub cannot tell. */
const findAccount = Effect.fnUntraced(function* (
  repo: string
): Effect.fn.Return<Account | null, never, Accounts> {
  const accounts = yield* Accounts;
  return yield* accounts.ownerOf(repo).pipe(Effect.orElseSucceed(() => null));
});

/**
 * Finds out which companies a skill names, and who really owns its source. GitHub is asked only
 * when a company is named and the source is not one of its known accounts.
 */
const identify = Effect.fnUntraced(function* (
  subject: Subject,
  registry: RegistryData
): Effect.fn.Return<Identity, never, Accounts> {
  const { name, aliases, self, origin } = subject;
  const claims = self.flatMap((one) => findClaims(registry, one));
  const mentions = findMentions(registry, [name, ...aliases].join(" / "));
  const named = [...new Set([...claims.map((claim) => claim.publisher), ...mentions])];
  const known = publisherOfRepo(registry, origin.repo);
  if (origin.repo === null || known !== null || named.length === 0) {
    return { claims, mentions, account: null, sourcePublisher: known };
  }
  const account = yield* findAccount(origin.repo);
  const isOwn = (publisher: Publisher): boolean =>
    account !== null && relationTo(publisher, account) === "own";
  return { claims, mentions, account, sourcePublisher: named.find(isOwn) ?? null };
});

/** Decides who published a skill by comparing its files with what was really published. */
export const assess = Effect.fnUntraced(function* (
  subject: Subject
): Effect.fn.Return<Assessment, never, Accounts | Registry | Repositories> {
  const registry = yield* Registry;
  const { name, origin } = subject;
  // The recorded source settles most checks alone, so nothing else is downloaded for those.
  const recorded = origin.repo ? [{ slug: origin.repo, folder: origin.folder ?? "" }] : [];
  const atSource = yield* compareWith(subject, registry, recorded);
  const matchAtSource = findExactMatch(atSource);
  if (matchAtSource) return verified(name, matchAtSource);

  const identity = yield* identify(subject, registry);
  const matchAtOwner = findExactMatch(creditTo(identity.sourcePublisher, atSource));
  if (matchAtOwner) return verified(name, matchAtOwner);

  const names = [...new Set([name, ...subject.aliases])];
  const claimed = new Set(identity.claims.map((claim) => claim.publisher));
  const candidates = withoutDuplicates([...recorded, ...findNamesakes(registry, names, claimed)]);
  const others = candidates.slice(recorded.length, MAX_CANDIDATES);
  const elsewhere = yield* compareWith(subject, registry, others);
  const matchElsewhere = findExactMatch(elsewhere);
  if (matchElsewhere) return verified(name, matchElsewhere);

  return explainMismatch(subject, registry, identity, {
    found: [...atSource.found, ...elsewhere.found],
    unreachable: [...atSource.unreachable, ...elsewhere.unreachable],
  });
});
