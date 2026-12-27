import { Array as Arr, Effect } from "effect";
import { Accounts } from "./accounts.ts";
import type { Account, Owner } from "./accounts.ts";
import type { Subject } from "./assessment.ts";
import { compareWith, isSame } from "./comparison.ts";
import type { Comparison } from "./comparison.ts";
import { toFileMap } from "./git.ts";
import { readSkills } from "./offers.ts";
import { AccountProof } from "./proof/account-proof.ts";
import type { Finding } from "./proof/account-proof.ts";
import type { Tie } from "./proof/rule.ts";
import { Repositories } from "./repositories.ts";
import { SkillDirectory } from "./skill-directory.ts";
import type { Listing } from "./skill-directory.ts";
import { ownerOf } from "./source.ts";

/** A company that is proven to be behind an account. */
export type Company = Readonly<{ name: string; proof: Tie | null }>;

/** A repository that a skill may be from, and who is behind it. */
export type Source = Readonly<{
  repo: string;
  comparison: Comparison;
  /** Null when GitHub gave no answer. */
  owner: Owner | null;
  /** Null when no established company is proven to be behind it. */
  company: Company | null;
}>;

export type Provenance = Readonly<{
  /** Null when nobody recorded where the skill comes from, and no original was found. */
  source: Source | null;
  /** A company's skill that this one is a changed copy of. */
  original: Source | null;
}>;

type Copy = Pick<Source, "repo" | "comparison">;
type Services = Accounts | AccountProof | Repositories | SkillDirectory;

/** Every one of them can mean another download. */
const MAX_COPIES = 2;
const AT_ONCE = { concurrency: "unbounded" } as const;

/**
 * What proves that a company is behind an account. A small company passes as itself, so only an
 * established one, with a well-known website, is trusted more than a stranger.
 */
export const readCompany = (account: Account, name: string, finding: Finding): Company | null => {
  const isEstablished = finding.wellKnown !== null && finding.wellKnown.length > 0;
  return finding.relation === "proven" && isEstablished
    ? { name: account.name ?? name, proof: finding.proof }
    : null;
};

/** Asks GitHub who owns a repository, and whether that is the company it is called after. */
const findOwner = Effect.fnUntraced(function* (
  repo: string
): Effect.fn.Return<Pick<Source, "owner" | "company">, never, Accounts | AccountProof> {
  const owner = yield* (yield* Accounts).ownerOf(repo).pipe(Effect.orElseSucceed(() => null));
  if (owner === null || owner.account.isPersonal) return { owner, company: null };
  const { account } = owner;
  const name = account.name ?? account.login;
  const finding = yield* (yield* AccountProof).relate(name, account);
  return { owner, company: readCompany(account, name, finding) };
});

const lookAt = (
  subject: Subject,
  repo: string,
  folder: string
): Effect.Effect<Source, never, Services> =>
  Effect.all([compareWith(subject, repo, folder), findOwner(repo)], AT_ONCE).pipe(
    Effect.map(([comparison, behind]) => ({ repo, comparison, ...behind }))
  );

/** Finds the listed skill in its repository, and compares the files. */
const compareWithListing = Effect.fnUntraced(function* (
  subject: Subject,
  { repo, name }: Listing
): Effect.fn.Return<Copy, never, Repositories> {
  const repositories = yield* Repositories;
  const offers = yield* repositories.open(repo).pipe(
    Effect.flatMap((repository) =>
      repository
        .entries("")
        .pipe(Effect.flatMap((entries) => readSkills(repository, toFileMap(entries))))
    ),
    Effect.orElseSucceed(() => [])
  );
  const offer = offers.find((one) => [one.name, ...one.skillNames].includes(name));
  if (offer === undefined) return { repo, comparison: { state: "not there" } };
  return { repo, comparison: yield* compareWith(subject, repo, offer.folder) };
});

/** Skills of the same name from other accounts that share files with this one. */
const findCopies = Effect.fnUntraced(function* (
  subject: Subject
): Effect.fn.Return<readonly Copy[], never, Repositories | SkillDirectory> {
  const { find } = yield* SkillDirectory;
  const own = subject.origin.repo === null ? null : ownerOf(subject.origin.repo);
  const listings = yield* Effect.forEach(
    new Set(subject.skillNames),
    (name) => find(name).pipe(Effect.orElseSucceed(() => [])),
    AT_ONCE
  );
  const others = Arr.dedupeWith(
    listings.flat().filter(({ repo }) => ownerOf(repo) !== own),
    (a, b) => a.repo === b.repo
  ).toSorted((a, b) => b.installs - a.installs);
  const copies = yield* Effect.forEach(
    others.slice(0, MAX_COPIES),
    (listing) => compareWithListing(subject, listing),
    AT_ONCE
  );
  return copies.filter(
    ({ comparison }) =>
      isSame(comparison) || (comparison.state === "different" && comparison.identical > 0)
  );
});

/**
 * Finds out where a skill comes from. What the installer recorded is only a lead: the files have
 * to be the same as the ones in that repository. A skill that is not from a proven company is also
 * compared with other skills of the same name, because it may be a copy of a company's.
 */
export const trace = Effect.fnUntraced(function* (
  subject: Subject
): Effect.fn.Return<Provenance, never, Services> {
  const { repo, folder } = subject.origin;
  const recorded = repo === null ? null : yield* lookAt(subject, repo, folder ?? "");
  if (recorded?.company) return { source: recorded, original: null };

  const copies = yield* findCopies(subject);
  const found = yield* Effect.forEach(
    copies,
    (copy) => findOwner(copy.repo).pipe(Effect.map((behind): Source => ({ ...copy, ...behind }))),
    AT_ONCE
  );
  const isExact = ({ comparison }: Source): boolean => isSame(comparison);
  const ofCompanies = found.filter(({ company }) => company !== null);
  const source = ofCompanies.find(isExact) ?? recorded ?? found.find(isExact) ?? null;
  const isFromCompany = source !== null && source.company !== null;
  return { source, original: isFromCompany ? null : (ofCompanies[0] ?? null) };
});
