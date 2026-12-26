import { ownerOf, publisherOfRepo } from "./registry.ts";
import type { Publisher, RegistryData } from "./registry.ts";

/** What a skill says about itself. */
export type SelfDescription = Readonly<{
  name: string;
  description: string | null;
  author: string | null;
}>;

/** A skill presenting itself as a company's own work. */
export type Claim = Readonly<{ publisher: Publisher; quote: string }>;

/** Shorter account names are one typo away from too many innocent ones. */
const MIN_IMITATED_LENGTH = 5;
const INVISIBLE = /[\u00AD\u200B-\u200F\u2060\uFEFF]/g;
const FOREIGN_LETTERS = "асеһіјӏорѕухνοαι";
const LATIN_LETTERS = "acehijlopsyxvoai";
const LOOKALIKES: ReadonlyMap<string, string | undefined> = new Map(
  [...FOREIGN_LETTERS].map((letter, index) => [letter, LATIN_LETTERS[index]])
);

/** Makes "Vеrcel" with a Cyrillic "е" read as "vercel". */
const normalize = (text: string): string =>
  [...text.normalize("NFKC").replace(INVISIBLE, "").toLowerCase()]
    .map((char) => LOOKALIKES.get(char) ?? char)
    .join("");

/** A regular expression for a company name, in which spaces also match hyphens. */
const namePattern = (alias: string): string =>
  alias.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/ /g, "[\\s-]+");

const MAKING =
  "made|created|maintained|published|built|written|provided|developed|authored|released|supported";

/** Phrases that present the skill as the company's own, not merely as being about its product. */
const claimPatterns = (alias: string): readonly RegExp[] => {
  const name = `\\b${namePattern(alias)}\\b`;
  return [
    new RegExp(`\\bofficial(ly)?\\s+(?:\\w+\\s+){0,3}?${name}`),
    new RegExp(`${name}(?:'s|’s)?\\s+(?:own\\s+)?official`),
    new RegExp(`\\b(?:${MAKING})\\s+by\\s+(?:the\\s+)?${name}`),
    new RegExp(`\\b(?:from|by)\\s+(?:the\\s+)?${name}[\\s,]+(?:engineering|team|labs|inc)\\b`),
  ];
};

const isAuthor = (author: string, alias: string): boolean => {
  const suffix = "(?:labs?|inc|team|engineering|pbc|corp|official|[<(]|\\S+@)";
  return new RegExp(`^@?${namePattern(alias)}(?:$|[\\s,.<(-]+${suffix})`).test(author);
};

const isMentioned = (text: string, alias: string): boolean =>
  new RegExp(`(^|[^a-z0-9])${namePattern(alias)}($|[^a-z0-9])`).test(text);

export const findClaims = (registry: RegistryData, self: SelfDescription): readonly Claim[] => {
  const author = normalize(self.author ?? "");
  const description = normalize(self.description ?? "");
  return registry.publishers.flatMap((publisher): readonly Claim[] => {
    if (publisher.aliases.some((alias) => isAuthor(author, alias))) {
      return [{ publisher, quote: `author: ${self.author}` }];
    }
    const phrase = publisher.aliases
      .flatMap(claimPatterns)
      .map((pattern) => pattern.exec(description)?.[0])
      .find((found) => found !== undefined);
    return phrase === undefined ? [] : [{ publisher, quote: phrase.trim() }];
  });
};

/** Companies whose name appears as a word in the text. This is a hint, not a claim. */
export const findMentions = (registry: RegistryData, text: string): readonly Publisher[] => {
  const normalized = normalize(text);
  return registry.publishers.filter((publisher) =>
    publisher.aliases.some((alias) => isMentioned(normalized, alias))
  );
};

/** Whether a name with a company in it means that company, and not the ordinary word. */
export const isNamedAfter = (name: string, { aliases, isOrdinaryWord }: Publisher): boolean =>
  isOrdinaryWord !== true || aliases.includes(normalize(name));

const isOneTypoApart = (a: string, b: string): boolean => {
  if (Math.abs(a.length - b.length) > 1) return false;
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

/** The official account that this one imitates, such as "vercel-labs" for "vercel-lab". */
export const imitatedAccount = (registry: RegistryData, repo: string): string | null => {
  if (publisherOfRepo(registry, repo) !== null) return null;
  const owner = ownerOf(repo);
  const isImitated = (official: string): boolean =>
    official.length >= MIN_IMITATED_LENGTH && isOneTypoApart(owner, official.toLowerCase());
  return registry.publishers.flatMap((publisher) => publisher.owners).find(isImitated) ?? null;
};
