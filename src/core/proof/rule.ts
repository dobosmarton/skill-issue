import type { Account } from "../accounts.ts";
import { compact, isMentionedIn } from "./company-name.ts";
import type { CompanyName } from "./company-name.ts";
import { isNamedAfter, labelOf, plainHostOf, websiteOf } from "./website.ts";

/** Does this account belong to this company? */
export type Question = Readonly<{ company: CompanyName; account: Account }>;

/** What an account has to do with a company. */
export type Relation = "proven" | "unconfirmed" | "unrelated";

/** Where websites stand in one list of well-known websites. Number 1 is the best known. */
export type Positions = ReadonlyMap<string, number>;

/** One list's view of the websites that carry the company's name. */
export type Ranking = Readonly<{
  positions: Positions;
  /** The best-known ones that really exist. */
  rivals: readonly string[];
}>;

/** The websites that compete for the company's name. */
export type Competition = Readonly<{
  rankings: readonly Ranking[];
  /** The host where a visitor of a website's front page ends up. */
  endsAt: ReadonlyMap<string, string>;
}>;

/** Where something was found that ties an account to a website. */
export type FoundOn = "GitHub" | "MCP Registry" | "front page" | "own page" | "section";

export type Tie = Readonly<{
  website: string;
  foundOn: FoundOn;
  /** The page that says so, if it was a page. */
  url?: string;
  /** False for a page that links to the account, but not in a way that vouches for it. */
  isProof: boolean;
}>;

/** How often a page links to each GitHub account. */
export type Links = Readonly<Record<string, number>>;

const RIVALS_PER_KIND = 4;
/** Up to here, reaching a position takes real visitors. Further down it is cheap to push. */
const HARD_TO_FAKE = 30_000;
/** Among well-known websites, a position this much better is a clear difference. */
const CLEARLY_BETTER = 2;
/** A website this well known is not one that was bought to pass as somebody. */
const FAMOUS = 1_000;

const positionIn = (positions: Positions, website: string): number =>
  positions.get(website) ?? Infinity;

/** The best-known websites with the exact name, then the ones with a usual addition. */
export const bestKnown = (company: CompanyName, positions: Positions): readonly string[] => {
  const named = [...positions.keys()]
    .filter((website) => websiteOf(website) === website && isNamedAfter(company, website))
    .toSorted((a, b) => positionIn(positions, a) - positionIn(positions, b));
  const isExact = (website: string): boolean =>
    company.exact.has(labelOf(website)) || company.exact.has(compact(website));
  const exact = named.filter(isExact).slice(0, RIVALS_PER_KIND);
  return [...new Set([...exact, ...named.slice(0, RIVALS_PER_KIND)])];
};

const isClearlyBetter = (positions: Positions, rival: string, website: string): boolean => {
  const [its, ours] = [positionIn(positions, rival), positionIn(positions, website)];
  return ours <= HARD_TO_FAKE ? its * CLEARLY_BETTER < ours : its < ours;
};

/** The websites with the company's name that are clearly better known than this one. */
const betterKnown = ({ positions, rivals }: Ranking, website: string): readonly string[] =>
  rivals.filter((rival) => rival !== website && isClearlyBetter(positions, rival, website));

/** Whether a rival sends its visitors to this website. Then it is no rival. */
const leadsTo = (endsAt: Competition["endsAt"], rival: string, website: string): boolean =>
  websiteOf(endsAt.get(rival) ?? null) === website;

/** Whether two front pages are one and the same page in the end. */
const areOnePage = (endsAt: Competition["endsAt"], rival: string, website: string): boolean => {
  const end = endsAt.get(rival);
  return end !== undefined && end === endsAt.get(website);
};

/** Whether no other website with the company's name is clearly better known. */
export const isUnrivalled = (
  ranking: Ranking,
  endsAt: Competition["endsAt"],
  website: string
): boolean => betterKnown(ranking, website).every((rival) => leadsTo(endsAt, rival, website));

/** Whether the account is called exactly like the company, in its address or on its profile. */
const isCalledLike = ({ company: { exact }, account: { login, name } }: Question): boolean =>
  [login, name ?? "", ...(name ?? "").split(/\s+/)].some((one) => exact.has(compact(one)));

/** A company can prove a famous website that has another name than its product. */
const isFamousOwner = (
  question: Question,
  { positions }: Ranking,
  { website, foundOn }: Tie
): boolean =>
  foundOn === "GitHub" && isCalledLike(question) && positionIn(positions, website) <= FAMOUS;

/**
 * The one comparison that every proof has to pass, wherever it was found: the website must carry
 * the company's name, and no better-known website may do so too. Anyone can buy a website with a
 * company's name in it and prove to own that.
 *
 * What a front page says is said by the page where the visitor ends up. So there, a rival that
 * ends at the same page is no rival either.
 */
const holdsIn =
  (question: Question, endsAt: Competition["endsAt"], ranking: Ranking) =>
  (tie: Tie): boolean => {
    const { website, foundOn, isProof } = tie;
    const isNoRival = (rival: string): boolean =>
      leadsTo(endsAt, rival, website) ||
      (foundOn === "front page" && areOnePage(endsAt, rival, website));
    return (
      isProof &&
      (isNamedAfter(question.company, website) || isFamousOwner(question, ranking, tie)) &&
      betterKnown(ranking, website).every(isNoRival)
    );
  };

/**
 * What proves that the account is the company's own, or null. Every list must accept a proof. It
 * need not be the same one, because a company can have several websites.
 */
export const findProof = (
  question: Question,
  { rankings, endsAt }: Competition,
  ties: readonly Tie[]
): Tie | null => {
  const accepted = rankings.map((ranking) => ties.find(holdsIn(question, endsAt, ranking)));
  return accepted.every((tie) => tie !== undefined) ? (accepted[0] ?? null) : null;
};

/**
 * A page vouches for the account that it links to most, if that account carries the company's
 * name. Pages also link to customers, partners and the makers of their scripts.
 */
export const vouchesFor = ({ company, account }: Question, links: Links): boolean => {
  const login = account.login.toLowerCase();
  const own = links[login] ?? 0;
  if (own === 0 || company.exact.size === 0 || !isMentionedIn(company, login)) return false;
  const others = Object.entries(links).filter(([other]) => other !== login);
  const most = Math.max(0, ...others.map(([, count]) => count));
  return own > most || (own === most && company.spellings.has(compact(login)));
};

/** Whether anything at all suggests that the organisation could be the company's own. */
export const mayBelong = (
  { company, account: { login, name, homepage } }: Question,
  { endsAt }: Competition,
  ties: readonly Tie[]
): boolean => {
  const end = websiteOf(endsAt.get(plainHostOf(homepage) ?? "") ?? null);
  return (
    [login, name, homepage].some((text) => text !== null && isMentionedIn(company, text)) ||
    (end !== null && isNamedAfter(company, end)) ||
    ties.some((tie) => tie.url !== undefined && isNamedAfter(company, tie.website))
  );
};
