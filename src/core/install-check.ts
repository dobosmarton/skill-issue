import { Array as Arr, Effect } from "effect";
import { Accounts } from "./accounts.ts";
import type { Account } from "./accounts.ts";
import type { Assessment } from "./assessment.ts";
import { findClaims } from "./claims.ts";
import type { Claim } from "./claims.ts";
import type { RepositoryUnavailable } from "./errors.ts";
import { toFileMap } from "./git.ts";
import type { InstallRequest } from "./install-command.ts";
import { readSkills } from "./offers.ts";
import type { Offer } from "./offers.ts";
import { AccountProof, isDisproved } from "./proof/account-proof.ts";
import { isSameCompany } from "./proof/company-name.ts";
import { KnownWebsites } from "./proof/known-websites.ts";
import { Repositories } from "./repositories.ts";
import type { Repository } from "./repository.ts";
import { hostOf, toSlug } from "./source.ts";
import { describeFalseClaim } from "./verdict/name-problems.ts";

type Services = Accounts | AccountProof | KnownWebsites | Repositories;
type OfferClaim = Readonly<{ skill: string; claim: Claim }>;

const LOCAL_PATH = /^[./~]/;
/** Each one means more questions to others, and the user is waiting. */
const MAX_COMPANIES = 5;

/** Finds websites that offer skills under a company's name, but are not the company's. */
export const checkWebsite = Effect.fnUntraced(function* (
  source: string
): Effect.fn.Return<Assessment | null, never, KnownWebsites> {
  const host = LOCAL_PATH.test(source) ? null : hostOf(source);
  const original = host === null ? null : yield* (yield* KnownWebsites).imitatedBy(host);
  if (original === null) return null;
  return {
    verdict: "blocked",
    headline: `${host} offers skills under the name of ${original}, but it is another website.`,
    details: ["Anyone can buy a website with a company's name in it."],
    problems: ["imitation"],
    dangers: [],
  };
});

/** One claim for each company that the offered skills say they are from. */
const findOfferClaims = (offers: readonly Offer[]): readonly OfferClaim[] =>
  Arr.dedupeWith(
    offers.flatMap(({ name, self }) =>
      self.flatMap(findClaims).map((claim) => ({ skill: name, claim }))
    ),
    (one, other) => isSameCompany(one.claim.company, other.claim.company)
  );

/** Only a claim that is certainly false stops an installation. */
const disprove = Effect.fnUntraced(function* (
  { skill, claim }: OfferClaim,
  account: Account
): Effect.fn.Return<Assessment | null, never, AccountProof> {
  if (isSameCompany(account.login, claim.company)) return null;
  const finding = yield* (yield* AccountProof).relate(claim.company, account);
  if (!isDisproved(finding)) return null;
  const { verdict, headline, details } = describeFalseClaim(skill, claim);
  const source = `It comes from the GitHub account ${account.login}.`;
  return {
    verdict,
    headline,
    details: [...details, source],
    problems: ["false claim"],
    dangers: [],
  };
});

/** Finds the first impostor among the skills an install command would add from a repository. */
const checkRepository = Effect.fnUntraced(function* (
  repository: Repository,
  wanted: readonly string[]
): Effect.fn.Return<Assessment | null, RepositoryUnavailable, Accounts | AccountProof> {
  const files = toFileMap(yield* repository.entries(""));
  const isWanted = ({ name, skillNames }: Offer): boolean =>
    wanted.length === 0 || [name, ...skillNames].some((one) => wanted.includes(one));
  const claims = findOfferClaims((yield* readSkills(repository, files)).filter(isWanted));
  if (claims.length === 0) return null;
  const owner = yield* (yield* Accounts)
    .ownerOf(repository.slug)
    .pipe(Effect.orElseSucceed(() => null));
  if (owner === null) return null;
  const results = yield* Effect.forEach(
    claims.slice(0, MAX_COMPANIES),
    (claim) => disprove(claim, owner.account),
    { concurrency: "unbounded" }
  );
  return results.find((result) => result !== null) ?? null;
});

/**
 * Checks a source before anything is downloaded into a skills folder. Only a false claim to be
 * from a company stops it. Everything else passes here: the skill gets a full check before it can
 * run, so the user is asked only once.
 */
export const checkInstall = Effect.fnUntraced(function* ({
  source,
  skills,
}: InstallRequest): Effect.fn.Return<Assessment | null, never, Services> {
  const slug = toSlug(source);
  if (slug === null) return yield* checkWebsite(source);
  const repositories = yield* Repositories;
  return yield* repositories.open(slug).pipe(
    Effect.flatMap((repository) => checkRepository(repository, skills)),
    Effect.orElseSucceed(() => null)
  );
});
