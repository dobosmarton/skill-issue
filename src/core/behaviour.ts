import { Clock, Effect } from "effect";
import type { FileSystem } from "effect";
import type { Subject } from "./assessment.ts";
import { readContents } from "./contents.ts";
import type { Contents, FileSource, UnreadFile } from "./contents.ts";
import { findDangers, isUnreadable } from "./dangers.ts";
import type { Danger } from "./dangers.ts";
import type { ReadError } from "./errors.ts";
import { findFacts } from "./facts.ts";
import type { Facts } from "./facts.ts";
import { findMissingFiles } from "./missing-files.ts";
import { Reviewer } from "./reviewer.ts";
import type { Excused, Review, ReviewRequest } from "./reviewer.ts";

/** What a skill does, as far as its files and a review of them show. */
export type Behaviour = Readonly<{
  facts: Facts;
  /** Dangers that the user is not told about. */
  unexcused: readonly Danger[];
  excused: Excused;
  /** Programs that it runs, but does not contain. */
  missing: readonly string[];
  unread: readonly UnreadFile[];
  /** Files that no review has room for. */
  tooLarge: readonly string[];
  /** Whether there was anything to review at all. */
  isReadable: boolean;
  /** False when some file could not be read, so nobody knows all that it does. */
  isFullyRead: boolean;
  /** One for each part of the skill that was reviewed. */
  reviews: readonly Review[];
  /** Files that the AI model could not be reached for. */
  unreviewedFiles: number;
}>;

type Described = Pick<Subject, "name" | "self">;
type Reviewed = Pick<Behaviour, "reviews" | "unreviewedFiles">;

const REVIEWS_AT_ONCE = 4;
/** The plugin has two minutes for a whole check. What is unanswered by then stays unreviewed. */
const REVIEW_TIME_MS = 90_000;
/** More dangerous lines than this are no longer something that a description can explain. */
const MAX_EXCUSED = 12;

const NOTHING_EXCUSED: Excused = { stated: [], mentioned: [] };

export const isReviewed = ({ isReadable, unreviewedFiles }: Behaviour): boolean =>
  isReadable && unreviewedFiles === 0;

const describe = ({ self }: Described): readonly string[] =>
  self.map((one) => `${one.name}: ${one.description ?? "(no description)"}`);

/** Null when there is no answer before the deadline. */
const reviewPart = Effect.fnUntraced(function* (
  request: ReviewRequest,
  deadline: number
): Effect.fn.Return<Review | null, never, Reviewer> {
  const reviewer = yield* Reviewer;
  const timeLeft = deadline - (yield* Clock.currentTimeMillis);
  return yield* reviewer.review(request).pipe(
    Effect.timeout(Math.max(timeLeft, 0)),
    Effect.orElseSucceed(() => null)
  );
});

const reviewParts = Effect.fnUntraced(function* (
  described: Described,
  { parts, unread }: Contents
): Effect.fn.Return<Reviewed, never, Reviewer> {
  const { name } = described;
  const descriptions = describe(described);
  const isWhole = parts.length === 1 && unread.length === 0;
  const deadline = (yield* Clock.currentTimeMillis) + REVIEW_TIME_MS;
  const answers = yield* Effect.forEach(
    parts,
    (texts) => reviewPart({ name, descriptions, texts, isWhole }, deadline),
    { concurrency: REVIEWS_AT_ONCE }
  );
  const unanswered = parts.filter((_, index) => answers[index] === null).flat();
  return {
    reviews: answers.filter((answer) => answer !== null),
    unreviewedFiles: new Set(unanswered.map(({ path }) => path)).size,
  };
});

/** Without an answer, nothing is excused. */
const findExcused = Effect.fnUntraced(function* (
  described: Described,
  dangers: readonly Danger[]
): Effect.fn.Return<Excused, never, Reviewer> {
  const reviewer = yield* Reviewer;
  const askable = dangers.filter((danger) => !isUnreadable(danger)).slice(0, MAX_EXCUSED);
  const isDescribed = described.self.some(({ description }) => description);
  if (askable.length === 0 || !isDescribed) return NOTHING_EXCUSED;
  return yield* reviewer
    .findExcused({ name: described.name, descriptions: describe(described), dangers: askable })
    .pipe(Effect.orElseSucceed(() => NOTHING_EXCUSED));
});

/** Finds out what a skill does, whoever published it. */
export const study = Effect.fnUntraced(function* (
  described: Described,
  source: FileSource
): Effect.fn.Return<Behaviour, ReadError, Reviewer | FileSystem.FileSystem> {
  const contents = yield* readContents(source);
  const dangers = findDangers(contents);
  const [reviewed, excused] = yield* Effect.all(
    [reviewParts(described, contents), findExcused(described, dangers)],
    { concurrency: "unbounded" }
  );
  const known = new Set([...excused.stated, ...excused.mentioned]);
  return {
    ...reviewed,
    facts: findFacts(contents),
    unexcused: dangers.filter((danger) => !known.has(danger)),
    excused,
    missing: findMissingFiles(contents.texts, source.paths),
    unread: contents.unread,
    tooLarge: contents.tooLarge,
    isReadable: contents.parts.length > 0,
    isFullyRead: contents.isFullyRead,
  };
});
