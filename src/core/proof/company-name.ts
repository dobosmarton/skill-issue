/** A company's name, in the forms that the names of accounts and websites are compared with. */
export type CompanyName = Readonly<{
  /** The name without additions such as "Inc" or "AI", to search with. */
  short: string;
  /** Letters and digits only, with and without those additions. */
  exact: ReadonlySet<string>;
  /** Also with the additions that companies use in addresses, such as "getstripe". */
  spellings: ReadonlySet<string>;
}>;

const INVISIBLE = /[\u00AD\u200B-\u200F\u2060\uFEFF]/g;
const FOREIGN_LETTERS = "асеһіјӏорѕухνοαι";
const LATIN_LETTERS = "acehijlopsyxvoai";
const LOOKALIKES: ReadonlyMap<string, string | undefined> = new Map(
  [...FOREIGN_LETTERS].map((letter, index) => [letter, LATIN_LETTERS[index]])
);

const NOT_PART_OF_A_NAME = new Set(
  "the official inc llc ltd gmbh corp corporation pbc co company team engineering".split(" ")
);
const ADDITION = /[\s.-]+(?:labs?|inc|hq|ai|io|dev|com|software|technologies|team|app|cloud)$/i;
const BEFORE = ["", ..."get use try go join with the run".split(" ")];
const AFTER = [
  "",
  ..."hq lang js ml ai io app dev labs lab inc co org tech cloud data db project".split(" "),
  ..."software team platform api".split(" "),
];
/** One letter says too little to tell companies apart. */
const MIN_LENGTH = 2;

/** Makes "Vеrcel" with a Cyrillic "е" read as "vercel", the way a person sees it. */
export const asSeen = (text: string): string =>
  [...text.normalize("NFKC").replace(INVISIBLE, "").toLowerCase()]
    .map((char) => LOOKALIKES.get(char) ?? char)
    .join("");

/** Only the letters and digits, so that "Hugging Face" and "hugging-face" are the same. */
export const compact = (text: string): string =>
  text
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]/g, "");

const isPartOfName = (word: string): boolean => !NOT_PART_OF_A_NAME.has(word.replace(/\.$/, ""));

/** "the stripe team" becomes "stripe". A name of only such words stays as it is. */
const withoutOrdinaryWords = (name: string): string => {
  const words = name.replace(/[,()]/g, " ").trim().split(/\s+/);
  const first = words.findIndex(isPartOfName);
  const last = words.findLastIndex(isPartOfName);
  return first === -1 ? name : words.slice(first, last + 1).join(" ");
};

const shorten = (name: string): string => {
  const short = withoutOrdinaryWords(name).replace(ADDITION, "");
  return compact(short).length >= MIN_LENGTH ? short : name;
};

export const readCompanyName = (written: string): CompanyName => {
  const name = asSeen(written);
  const short = shorten(name);
  // A name without any Latin letter leaves nothing to compare, so nothing can be proven for it.
  const exact = [name, short].map(compact).filter(Boolean);
  const spellings = exact.flatMap((one) =>
    BEFORE.flatMap((before) => AFTER.map((after) => before + one + after))
  );
  return { short, exact: new Set(exact), spellings: new Set(spellings) };
};

/** Whether the company's name is part of a text. With nothing to compare, it may be. */
export const isMentionedIn = ({ short }: CompanyName, text: string): boolean =>
  compact(asSeen(text)).includes(compact(short));
