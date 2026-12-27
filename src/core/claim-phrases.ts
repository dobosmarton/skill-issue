import { withoutTricks } from "./proof/company-name.ts";

/** Who a text says that the skill is from, and the words that say so. */
export type Claimed = Readonly<{ company: string; quote: string }>;

type Phrase = Readonly<{
  pattern: RegExp;
  /** Picks the name out of the words that the pattern captured. */
  readName: (words: readonly string[]) => readonly string[];
}>;

const WORD = String.raw`[\p{L}\p{N}][\p{L}\p{N}&-]*(?:\.[\p{L}\p{N}]+)*`;
const upTo = (count: number): string => `(${WORD}(?:\\s+${WORD}){0,${count - 1}}?)`;
const atLeast = (count: number): string => `(${WORD}(?:\\s+${WORD}){0,${count - 1}})`;

const SKILL = "(?:skills?|plugins?)";
const THING =
  "(?:skills?|plugins?|agents?|helpers?|integrations?|extensions?|toolkit|assistants?|connectors?|collection|pack|guidelines)";
const MADE =
  "(?:made|created|maintained|published|built|written|provided|developed|authored|released|supported)";
/** An honest skill says "not the official Stripe skill". */
const NOT_DENIED = "(?<!\\b(?:not|never|isn['’]t|aren['’]t)\\s+(?:(?:an?|the)\\s+)?)";
const SENTENCE_START = "(?:^|[.!?;:(]\\s*)";
const ABOUT_ITSELF = `(?:^|[.,!?;:(]\\s*|\\b(?:${THING}|it|is|are)\\s+)`;
const SENTENCE_END = "(?=\\s*(?:[.,;:!)]|$))";
/** "The Slack team channel" is a place, not a maker. */
const PLACE = "(?:channel|board|calendar|workspace|page|project|space|chat|drive)s?\\b";

/** Words that follow "by" or "the", but name nobody in particular. */
const NOBODY = new Set(
  [
    "a an the this that your our my its their his her you me us them user users hand default ai",
    "agent agents community everyone anyone others people contributors volunteers open",
    "core dev development platform security design product support marketing sales data ops devops",
    "backend frontend engineering same whole entire internal project",
  ].flatMap((line) => line.split(" "))
);
/** "The official Stripe SDK" is something that a skill uses, not what it is. */
const USED = new Set(
  "api cli sdk docs documentation client library package mcp server app website".split(" ")
);

const isCapitalised = (word: string): boolean => /^[\p{Lu}\p{N}]/u.test(word);

/** The first words with a capital that stand together, such as "Hugging Face". */
const properName = (words: readonly string[]): readonly string[] => {
  const start = words.findIndex(isCapitalised);
  if (start === -1) return [];
  const rest = words.slice(start);
  const end = rest.findIndex((word) => !isCapitalised(word));
  return end === -1 ? rest : rest.slice(0, end);
};

/** For a phrase that shows where the name ends, so that it needs no capitals. */
const enclosedName = (words: readonly string[]): readonly string[] => {
  const proper = properName(words);
  if (proper.length > 0) return proper;
  return words.length <= 2 ? words : [];
};

/** For a phrase that shows only where the name ends, such as "Hugging Face's". */
const nameAtEnd = (words: readonly string[]): readonly string[] => {
  const start = words.findLastIndex((word) => !isCapitalised(word)) + 1;
  return words.slice(Math.min(start, words.length - 1));
};

const phrase = (source: string, readName: Phrase["readName"]): Phrase => ({
  pattern: new RegExp(source, "iu"),
  readName,
});

const PHRASES: readonly Phrase[] = [
  phrase(`${NOT_DENIED}\\bofficial(?:ly)?\\s+${upTo(4)}\\s+${SKILL}\\b`, enclosedName),
  phrase(
    `${SENTENCE_START}(?:(?:the|an?|this is (?:the|an))\\s+)?official\\s+${upTo(4)}\\s+${THING}\\b`,
    enclosedName
  ),
  phrase(`${SENTENCE_START}(?:the\\s+)?official\\s+${atLeast(3)}${SENTENCE_END}`, properName),
  phrase(
    `${NOT_DENIED}\\bofficial\\s+${THING}\\s+(?:from|by|for|of)\\s+(?:the\\s+)?${atLeast(3)}`,
    properName
  ),
  phrase(
    `${NOT_DENIED}\\bofficial\\s+${THING}\\s+(?:from|by|for|of)\\s+(?:the\\s+)?${upTo(2)}${SENTENCE_END}`,
    enclosedName
  ),
  phrase(`${atLeast(3)}['’]s\\s+(?:own\\s+)?official\\s+${THING}\\b`, nameAtEnd),
  phrase(
    `${NOT_DENIED}${ABOUT_ITSELF}${MADE}(?:\\s+and\\s+${MADE})?\\s+by\\s+(?:the\\s+)?${atLeast(3)}`,
    properName
  ),
  phrase(
    `${NOT_DENIED}${ABOUT_ITSELF}${MADE}(?:\\s+and\\s+${MADE})?\\s+by\\s+(?:the\\s+)?${upTo(2)}${SENTENCE_END}`,
    enclosedName
  ),
  phrase(
    `\\b(?:from|by)\\s+(?:the\\s+)?${upTo(3)}[\\s,]+(?:engineering|team|labs|inc)\\b(?!\\s+${PLACE})`,
    enclosedName
  ),
];

const IS_THING = new RegExp(`^${THING}$`, "iu");
/** Without capitals to go by, "STRIPE SKILL" looks like one name. */
const beforeThing = (words: readonly string[]): readonly string[] => {
  const end = words.findIndex((word) => IS_THING.test(word));
  return end === -1 ? words : words.slice(0, end);
};

const isCompany = (words: readonly string[]): boolean => {
  const small = words.map((word) => word.toLowerCase());
  return small.length > 0 && !NOBODY.has(small[0] ?? "") && !small.some((word) => USED.has(word));
};

/**
 * Finds the companies that a description names as the maker of the skill. There is no list of
 * companies here: only the shape of the sentence counts.
 */
export const findClaimed = (description: string): readonly Claimed[] => {
  const text = withoutTricks(description);
  return PHRASES.flatMap(({ pattern, readName }): readonly Claimed[] => {
    const [quote, captured] = pattern.exec(text) ?? [];
    if (quote === undefined || captured === undefined) return [];
    const words = beforeThing(readName(captured.split(/\s+/)));
    if (!isCompany(words)) return [];
    return [{ company: words.join(" "), quote: quote.replace(/^[\s.,!?;:(]+/, "").trim() }];
  });
};
