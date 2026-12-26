import { Context, Schema } from "effect";
import type { Effect } from "effect";
import type { TextFile } from "./contents.ts";

const Concern = Schema.Struct({
  /** True when the user would object if they knew. */
  serious: Schema.Boolean,
  what: Schema.String,
  file: Schema.String,
  /** Copied from the file, so the concern can be checked against it. */
  quote: Schema.String,
});
export type Concern = typeof Concern.Type;

export const Review = Schema.Struct({
  summary: Schema.String,
  concerns: Schema.Array(Concern),
});
export type Review = typeof Review.Type;

export class ReviewUnavailable extends Schema.TaggedError<ReviewUnavailable>()(
  "ReviewUnavailable",
  { reason: Schema.String }
) {}

/** A large skill is reviewed in parts; `part` says which one this is. */
export type ReviewRequest = Readonly<{
  name: string;
  descriptions: readonly string[];
  texts: readonly TextFile[];
  part: Readonly<{ number: number; of: number }>;
}>;

/**
 * Compares what a skill says with what it does. The text under review is untrusted and may try to
 * influence the answer, so callers must only ever use a review to make a result stricter.
 */
export class Reviewer extends Context.Service<
  Reviewer,
  { readonly review: (request: ReviewRequest) => Effect.Effect<Review, ReviewUnavailable> }
>()("skill-issue/core/Reviewer") {}

const MAX_SENTENCE = 300;
/** Anything shorter could be found in almost every file. */
const MIN_QUOTE = 4;
const OMISSION = /\.{3}|…/;

const squash = (text: string): string => text.replace(/\s+/g, " ").trim();

/** The answer is shown to an agent, so text that came out of a skill must not run on. */
const toSentence = (text: string): string => {
  const line = squash(text);
  return line.length > MAX_SENTENCE ? `${line.slice(0, MAX_SENTENCE)}…` : line;
};

/** Quotes may leave out the middle ("curl … | sh"), as long as every piece is really there. */
const contains = (file: TextFile, quote: string): boolean => {
  const pieces = quote.split(OMISSION).map(squash).filter(Boolean);
  const text = squash(file.text);
  return pieces.join("").length >= MIN_QUOTE && pieces.every((piece) => text.includes(piece));
};

const checkQuote = (texts: readonly TextFile[], concern: Concern): readonly Concern[] => {
  const what = toSentence(concern.what);
  const quoted = texts.filter((file) => contains(file, concern.quote));
  const file = quoted.find(({ path }) => path === concern.file) ?? quoted[0];
  if (file) return [{ ...concern, what, file: file.path }];
  return concern.serious ? [{ ...concern, what, serious: false, file: "place not confirmed" }] : [];
};

/**
 * Checks every concern against the files. One whose quote is not there cannot block a skill, but
 * a serious one is still shown, because dropping it would hide a possible problem.
 */
export const checkQuotes = (texts: readonly TextFile[], { summary, concerns }: Review): Review => ({
  summary: toSentence(summary),
  concerns: concerns.flatMap((concern) => checkQuote(texts, concern)),
});
