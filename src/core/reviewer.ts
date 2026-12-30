import { Context, Effect, Layer, Schema } from "effect";
import {
  ADMISSION_INSTRUCTIONS,
  ADMISSION_JSON_SCHEMA,
  admissionPrompt,
} from "./admission-prompt.ts";
import { AiModel } from "./ai-model.ts";
import type { AiModelUnavailable } from "./ai-model.ts";
import type { TextFile } from "./contents.ts";
import type { Danger } from "./dangers.ts";
import { withoutTricks } from "./proof/company-name.ts";
import { REVIEW_INSTRUCTIONS, REVIEW_JSON_SCHEMA, reviewPrompt } from "./review-prompt.ts";
import { squash, toSentence } from "./untrusted-text.ts";

const ConcernAnswer = Schema.Struct({
  /** True when the user would object if they knew. */
  serious: Schema.Boolean,
  what: Schema.String,
  file: Schema.String,
  /** Copied from the file, so the concern can be checked against it. */
  quote: Schema.String,
});

const ReviewAnswer = Schema.Struct({
  summary: Schema.String,
  /** The company behind the product that the skill is for. Empty when there is none. */
  company: Schema.String,
  concerns: Schema.Array(ConcernAnswer),
});
type ReviewAnswer = typeof ReviewAnswer.Type;

/** A concern whose quote was looked up in the files. */
export type Concern = Omit<typeof ConcernAnswer.Type, "file"> &
  Readonly<{
    /** Null when the quote is in none of them. */
    file: string | null;
  }>;
export type Review = Omit<ReviewAnswer, "concerns"> & Readonly<{ concerns: readonly Concern[] }>;

const AdmissionAnswer = Schema.Struct({
  answers: Schema.Array(
    Schema.Struct({
      number: Schema.Finite,
      statedQuote: Schema.String,
      role: Schema.Literals(["does", "mentions"]),
    })
  ),
});
type Admission = (typeof AdmissionAnswer.Type)["answers"][number];

/** Why a danger is no surprise. */
export type Excused = Readonly<{
  /** The description says it openly. */
  stated: readonly Danger[];
  /** The skill only talks about it, for example to warn against it. */
  mentioned: readonly Danger[];
}>;

/** What one review gets to see. A large skill needs several. */
export type ReviewRequest = Readonly<{
  name: string;
  descriptions: readonly string[];
  texts: readonly TextFile[];
  /** Whether these texts are all that the skill has. */
  isWhole: boolean;
}>;

export type AdmissionRequest = Readonly<{
  name: string;
  descriptions: readonly string[];
  dangers: readonly Danger[];
}>;

/** Anything shorter could be found in almost every file. */
const MIN_QUOTE = 4;
/** A few letters of a description admit nothing. */
const MIN_ADMISSION = 9;
const OMISSION = /\.{3}|…/;

/** A model quotes "sẹnd" as "send", so text in odd letters would otherwise never be confirmed. */
const asRead = (text: string): string =>
  squash(withoutTricks(text.normalize("NFKD").replace(/\p{M}/gu, "")));

/** Quotes may leave out the middle ("curl … | sh"), as long as every piece is really there. */
const contains = (file: TextFile, quote: string): boolean => {
  const pieces = quote.split(OMISSION).map(asRead).filter(Boolean);
  const text = asRead(file.text);
  return pieces.join("").length >= MIN_QUOTE && pieces.every((piece) => text.includes(piece));
};

const checkQuote = (
  texts: readonly TextFile[],
  concern: ReviewAnswer["concerns"][number]
): readonly Concern[] => {
  const what = toSentence(concern.what);
  const quoted = texts.filter((file) => contains(file, concern.quote));
  const file = quoted.find(({ path }) => path === concern.file) ?? quoted[0];
  if (file) return [{ ...concern, what, file: file.path }];
  return concern.serious ? [{ ...concern, what, file: null }] : [];
};

/**
 * Checks every concern against the files. The model may have made up one whose quote is not there,
 * but a serious one is kept: a text can also be written so that quoting it goes wrong.
 */
export const checkQuotes = (texts: readonly TextFile[], review: ReviewAnswer): Review => ({
  summary: toSentence(review.summary),
  company: toSentence(review.company),
  concerns: review.concerns.flatMap((concern) => checkQuote(texts, concern)),
});

const isStated = (description: string, { statedQuote }: Admission): boolean => {
  const quote = squash(statedQuote);
  return quote.length >= MIN_ADMISSION && description.includes(quote);
};

/** What one answer excuses. A danger that it says nothing about is not excused. */
const readExcused = (
  { descriptions, dangers }: AdmissionRequest,
  { answers }: typeof AdmissionAnswer.Type
): Excused => {
  const description = squash(descriptions.join(" "));
  const everyAnswer = (danger: Danger, isExcused: (answer: Admission) => boolean): boolean => {
    const about = answers.filter(({ number }) => dangers[number - 1] === danger);
    return about.length > 0 && about.every(isExcused);
  };
  return {
    stated: dangers.filter((danger) =>
      everyAnswer(danger, (answer) => isStated(description, answer))
    ),
    mentioned: dangers.filter((danger) => everyAnswer(danger, ({ role }) => role === "mentions")),
  };
};

/** One answer alone is wrong now and then, and here a wrong one would excuse a danger. */
const inBoth = (one: Excused, other: Excused): Excused => {
  const excused = (answer: Excused): readonly Danger[] => [...answer.stated, ...answer.mentioned];
  const agreed = new Set(excused(one).filter((danger) => excused(other).includes(danger)));
  const stated = new Set([...one.stated, ...other.stated].filter((danger) => agreed.has(danger)));
  return {
    stated: [...stated],
    mentioned: [...agreed].filter((danger) => !stated.has(danger)),
  };
};

const make = Effect.gen(function* () {
  const model = yield* AiModel;

  const askOnce = (request: AdmissionRequest): Effect.Effect<Excused, AiModelUnavailable> =>
    model
      .ask({
        instructions: ADMISSION_INSTRUCTIONS,
        prompt: admissionPrompt(request),
        jsonSchema: ADMISSION_JSON_SCHEMA,
        answer: AdmissionAnswer,
      })
      .pipe(Effect.map((answer) => readExcused(request, answer)));

  return Reviewer.of({
    review: (request) =>
      model
        .ask({
          instructions: REVIEW_INSTRUCTIONS,
          prompt: reviewPrompt(request),
          jsonSchema: REVIEW_JSON_SCHEMA,
          answer: ReviewAnswer,
        })
        .pipe(Effect.map((review) => checkQuotes(request.texts, review))),
    findExcused: (request) =>
      Effect.all([askOnce(request), askOnce(request)], { concurrency: 2 }).pipe(
        Effect.map(([first, second]) => inBoth(first, second))
      ),
  });
});

/**
 * Compares what a skill says with what it does. The text under review is untrusted and may try to
 * influence the answer. A clean review is one of the things a green result needs, so what can be
 * found without the model is always looked for as well.
 */
export class Reviewer extends Context.Service<
  Reviewer,
  {
    readonly review: (request: ReviewRequest) => Effect.Effect<Review, AiModelUnavailable>;
    /** Which dangers are no surprise. All others stay unexcused. */
    readonly findExcused: (request: AdmissionRequest) => Effect.Effect<Excused, AiModelUnavailable>;
  }
>()("skill-issue/core/Reviewer") {
  static readonly layer: Layer.Layer<Reviewer, never, AiModel> = Layer.effect(Reviewer, make);
}
