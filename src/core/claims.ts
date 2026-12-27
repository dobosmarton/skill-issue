import { findClaimed } from "./claim-phrases.ts";
import {
  compact,
  isSameCompany,
  isWordIn,
  readCompanyName,
  withoutTricks,
} from "./proof/company-name.ts";

/** What a skill says about itself. */
export type SelfDescription = Readonly<{
  name: string;
  description: string | null;
  author: string | null;
}>;

/** A company that a skill names. */
export type Mention = Readonly<{
  company: string;
  /** The words that present the skill as the company's own. Null when it is only about them. */
  claim: string | null;
}>;
export type Claim = Mention & Readonly<{ claim: string }>;

/** What can only be the end of a company's name, never of a person's. */
const COMPANY_ENDING =
  /[\s,]+(?:inc|llc|ltd|gmbh|corp|corporation|pbc|team|labs|engineering|official)\.?$/i;
/** Shorter names are one typo away from too many innocent ones. */
const MIN_IMITATED_LENGTH = 5;

/** "Anthropic <support@anthropic.com>" becomes "Anthropic". */
const authorName = (author: string): string =>
  withoutTricks(author)
    .replace(/[<(].*$/s, "")
    .replace(/^\s*@/, "")
    .trim();

/** Whether the author is named like a company, or like what the skill is for. */
const isCompanyAuthor = (author: string, { name, description }: SelfDescription): boolean =>
  COMPANY_ENDING.test(author) ||
  isWordIn(readCompanyName(author), `${name} / ${description ?? ""}`);

/** Finds the companies that a skill presents as its maker, in the order of how clearly. */
export const findClaims = (self: SelfDescription): readonly Claim[] => {
  const author = authorName(self.author ?? "");
  const byAuthor =
    author !== "" && isCompanyAuthor(author, self)
      ? [{ company: author, claim: `author: ${self.author}` }]
      : [];
  const byPhrase = findClaimed(self.description ?? "").map(({ company, quote }) => ({
    company,
    claim: quote,
  }));
  return [...byAuthor, ...byPhrase];
};

/** One entry per company. The first one is kept. */
const withoutRepeats = (mentions: readonly Mention[]): readonly Mention[] =>
  mentions.filter(
    ({ company }, index) =>
      mentions.findIndex((other) => isSameCompany(other.company, company)) === index
  );

const isAuthorOf = (company: string, { author }: SelfDescription): boolean =>
  author !== null && isSameCompany(authorName(author), company);

/**
 * The companies that a skill names: first the ones that it says it is from, then the ones that
 * the reviewer recognised. Being named as the author is a claim too.
 */
export const findMentions = (
  self: readonly SelfDescription[],
  recognised: readonly string[]
): readonly Mention[] => {
  const byReviewer = recognised.map((company): Mention => {
    const claiming = self.find((one) => isAuthorOf(company, one));
    return { company, claim: claiming ? `author: ${claiming.author}` : null };
  });
  // The reviewer knows how a company writes its name: "Google", not "Google LLC".
  const properName = (company: string): string =>
    recognised.find((one) => isSameCompany(one, company)) ?? company;
  const byItself = self
    .flatMap(findClaims)
    .map(({ company, claim }): Mention => ({ company: properName(company), claim }));
  const claimed = [...byItself, ...byReviewer.filter(({ claim }) => claim !== null)];
  return withoutRepeats([...claimed, ...byReviewer]);
};

/** The first author that is neither the one who published the skill nor a company it names. */
export const findOtherAuthor = (
  self: readonly SelfDescription[],
  publishers: readonly string[],
  mentions: readonly Mention[]
): string | null => {
  const isPublisher = (author: string): boolean =>
    publishers.some((name) => compact(name) === compact(author) || isSameCompany(name, author));
  const isMentioned = (author: string): boolean =>
    mentions.some(({ company }) => isSameCompany(company, author));
  const authors = self.map(({ author }) => authorName(author ?? "")).filter(Boolean);
  return authors.find((author) => !isPublisher(author) && !isMentioned(author)) ?? null;
};

const isOneTypoApart = (a: string, b: string): boolean => {
  if (a === b || Math.abs(a.length - b.length) > 1) return false;
  const start = [...a].findIndex((char, index) => char !== b[index]);
  if (start === -1) return true;
  const [restA, restB] = [a.slice(start), b.slice(start)];
  const replaced = restA.slice(1) === restB.slice(1);
  const added = restA === restB.slice(1);
  const removed = restA.slice(1) === restB;
  const swapped =
    restA[0] === restB[1] && restA[1] === restB[0] && restA.slice(2) === restB.slice(2);
  return replaced || added || removed || swapped;
};

/** Whether an account is called almost like a company, such as "vercell". */
export const imitates = (login: string, company: string): boolean => {
  const { exact, spellings } = readCompanyName(company);
  const written = compact(login);
  if (spellings.has(written)) return false;
  return [...exact].some(
    (name) => name.length >= MIN_IMITATED_LENGTH && isOneTypoApart(written, name)
  );
};

/** Whether an account is called like a company, such as "getstripe". */
export const isCalledLike = (login: string, company: string): boolean =>
  readCompanyName(company).spellings.has(compact(login));
