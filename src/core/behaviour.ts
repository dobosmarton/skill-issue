import { Effect } from "effect";
import type { FileSystem } from "effect";
import type { Subject } from "./assessment.ts";
import { readContents } from "./contents.ts";
import type { Contents, FileSource, UnreadFile } from "./contents.ts";
import { findDangers } from "./dangers.ts";
import type { Danger, DangerKind } from "./dangers.ts";
import type { ReadError } from "./errors.ts";
import { findFacts } from "./facts.ts";
import type { Facts } from "./facts.ts";
import { findMissingFiles } from "./missing-files.ts";
import { Reviewer } from "./reviewer.ts";
import type { Excused, Review } from "./reviewer.ts";

/** What a skill does, as far as its files and a review of them show. */
export type Behaviour = Readonly<{
  facts: Facts;
  /** Dangers that the user is not told about. */
  unexcused: readonly Danger[];
  excused: Excused;
  /** Programs that it runs, but does not contain. */
  missing: readonly string[];
  unread: readonly UnreadFile[];
  /** Whether there was anything to review at all. */
  isReadable: boolean;
  /** False when some file could not be read, so nobody knows all that it does. */
  isFullyRead: boolean;
  /** One for each part of the skill that Claude reviewed. */
  reviews: readonly Review[];
  /** Files that Claude could not be reached for. */
  unreviewedFiles: number;
}>;

type Described = Pick<Subject, "name" | "self">;
type Reviewed = Pick<Behaviour, "reviews" | "unreviewedFiles">;

const REVIEWS_AT_ONCE = 4;
/** More dangerous lines than this are no longer something that a description can explain. */
const MAX_EXCUSED = 12;
/** Nobody can agree to something that cannot be read. */
const NEVER_EXCUSED: ReadonlySet<DangerKind> = new Set([
  "hides text",
  "runs encoded text",
  "contains a compiled program",
]);

const NOTHING_EXCUSED: Excused = { stated: [], mentioned: [] };

export const isReviewed = ({ isReadable, unreviewedFiles }: Behaviour): boolean =>
  isReadable && unreviewedFiles === 0;

const describe = ({ self }: Described): readonly string[] =>
  self.map((one) => `${one.name}: ${one.description ?? "(no description)"}`);

const reviewParts = Effect.fnUntraced(function* (
  described: Described,
  parts: Contents["parts"]
): Effect.fn.Return<Reviewed, never, Reviewer> {
  const reviewer = yield* Reviewer;
  const descriptions = describe(described);
  const answers = yield* Effect.forEach(
    parts,
    (texts, index) =>
      reviewer
        .review({
          name: described.name,
          descriptions,
          texts,
          part: { number: index + 1, of: parts.length },
        })
        .pipe(Effect.orElseSucceed(() => null)),
    { concurrency: REVIEWS_AT_ONCE }
  );
  return {
    reviews: answers.filter((answer) => answer !== null),
    unreviewedFiles: parts.filter((_, index) => answers[index] === null).flat().length,
  };
});

/** Without an answer, nothing is excused. */
const findExcused = Effect.fnUntraced(function* (
  described: Described,
  dangers: readonly Danger[]
): Effect.fn.Return<Excused, never, Reviewer> {
  const reviewer = yield* Reviewer;
  const askable = dangers.filter(({ kind }) => !NEVER_EXCUSED.has(kind)).slice(0, MAX_EXCUSED);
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
    [reviewParts(described, contents.parts), findExcused(described, dangers)],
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
    isReadable: contents.parts.length > 0,
    isFullyRead: contents.isFullyRead,
  };
});
