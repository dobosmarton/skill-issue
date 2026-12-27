import { Effect } from "effect";
import type { FileSystem } from "effect";
import type { Assessment } from "./assessment.ts";
import type { SelfDescription } from "./claims.ts";
import { readContents } from "./contents.ts";
import type { Contents, FileSource, UnreadFile } from "./contents.ts";
import type { ReadError } from "./errors.ts";
import { findFacts } from "./facts.ts";
import type { Facts } from "./facts.ts";
import { publisherOfHost, Registry } from "./registry.ts";
import type { RegistryData } from "./registry.ts";
import { Reviewer } from "./reviewer.ts";
import type { Concern, Review } from "./reviewer.ts";
import { listSome } from "./wording.ts";

export type Reviewed = Readonly<{
  name: string;
  source: FileSource;
  self: readonly SelfDescription[];
}>;

type Outcome = Readonly<{ reviews: readonly Review[]; unreviewedFiles: number }>;

const MAX_NOTES = 4;
const REVIEWS_AT_ONCE = 4;

const line = (label: string, values: readonly string[]): readonly string[] =>
  values.length > 0 ? [`${label}: ${listSome(values)}.`] : [];

/** Addresses of known companies come last, so they cannot push a strange one out of view. */
const strangeFirst = (hosts: readonly string[], registry: RegistryData): readonly string[] => {
  const isKnown = (host: string): boolean => publisherOfHost(registry, host) !== null;
  return [...hosts.filter((host) => !isKnown(host)), ...hosts.filter(isKnown)];
};

/** Shown whatever the reviewer says, so a fooled reviewer cannot hide them. */
const describeFacts = (facts: Facts, registry: RegistryData): readonly string[] => [
  ...line("Runs by itself when the skill loads", facts.runsOnLoad),
  ...line("Contains scripts", facts.scripts),
  ...line("Contains compiled programs", facts.programs),
  ...line("Internet addresses in its code", strangeFirst(facts.hosts, registry)),
  ...line("Internet addresses in its text", strangeFirst(facts.links, registry)),
  ...line("Refers to", facts.secrets),
  ...line("Has encoded or invisible text", facts.hidden),
];

const describeUnread = (unread: readonly UnreadFile[]): readonly string[] => {
  const byReason = Map.groupBy(unread, (file) => file.reason);
  return [...byReason].flatMap(([reason, files]) =>
    line(
      `Not reviewed (${reason})`,
      files.map((file) => file.path)
    )
  );
};

const describeConcern = ({ what, file }: Concern): string =>
  `${what.replace(/\.$/, "")} (${file}).`;

const describeSummaries = (reviews: readonly Review[]): readonly string[] =>
  reviews.length > 0 ? [`What it does: ${reviews.map((review) => review.summary).join(" ")}`] : [];

const describeNotes = (concerns: readonly Concern[]): readonly string[] => {
  const shown = concerns.slice(0, MAX_NOTES);
  const hidden = concerns.length - shown.length;
  return [
    ...shown.map((concern) => `Worth knowing: ${describeConcern(concern)}`),
    ...(hidden > 0 ? [`${hidden} smaller remarks were left out.`] : []),
  ];
};

const describeMismatch = (name: string, { publisher, notPublishedBy }: Assessment): string => {
  const mismatch = "does things its description does not mention";
  if (publisher !== undefined) return `${name} is published by ${publisher}, but it ${mismatch}.`;
  return notPublishedBy === undefined
    ? `${name} ${mismatch}.`
    : `${name} is not published by ${notPublishedBy}, and it ${mismatch}.`;
};

const describeUnreviewed = (count: number): readonly string[] => {
  if (count === 0) return [];
  const [files, them] = count === 1 ? ["1 file", "it"] : [`${count} files`, "them"];
  return [
    `Claude could not be reached to review ${files}, so only the facts above are known about ${them}.`,
  ];
};

const reviewParts = Effect.fnUntraced(function* (
  { name, self }: Reviewed,
  parts: Contents["parts"]
): Effect.fn.Return<Outcome, never, Reviewer> {
  const reviewer = yield* Reviewer;
  const descriptions = self.map((one) => `${one.name}: ${one.description ?? "(no description)"}`);
  const answers = yield* Effect.forEach(
    parts,
    (texts, index) =>
      reviewer
        .review({ name, descriptions, texts, part: { number: index + 1, of: parts.length } })
        .pipe(Effect.orElseSucceed(() => null)),
    { concurrency: REVIEWS_AT_ONCE }
  );
  return {
    reviews: answers.filter((answer) => answer !== null),
    unreviewedFiles: parts.filter((_, index) => answers[index] === null).flat().length,
  };
});

/**
 * A review also objects to harmless things now and then. When a known company is behind a skill,
 * its word is therefore not enough to block it, and the user decides.
 */
const objectTo = (
  name: string,
  assessment: Assessment
): Pick<Assessment, "verdict" | "headline"> =>
  assessment.verdict === "blocked"
    ? assessment
    : {
        verdict: assessment.publisher === undefined ? "blocked" : "unknown",
        headline: describeMismatch(name, assessment),
      };

/** Who published a skill says nothing about files that nobody could read. */
const admitUnread = (
  assessment: Assessment,
  { isFullyRead, parts }: Contents
): Pick<Assessment, "verdict" | "headline"> => {
  const { verdict, headline } = assessment;
  if (isFullyRead || verdict === "blocked") return assessment;
  const finding = parts.length === 0 ? "it could not be read" : "not all of it could be read";
  const link = verdict === "verified" ? "but" : "and";
  return { verdict: "unknown", headline: `${headline.replace(/\.$/, "")}, ${link} ${finding}.` };
};

/**
 * Adds what a skill does to what is known about its publisher. That can only make the verdict
 * stricter, whoever published it.
 */
export const addBehaviour = Effect.fnUntraced(function* (
  assessment: Assessment,
  reviewed: Reviewed
): Effect.fn.Return<Assessment, ReadError, Registry | Reviewer | FileSystem.FileSystem> {
  const contents = yield* readContents(reviewed.source);
  const { reviews, unreviewedFiles } = yield* reviewParts(reviewed, contents.parts);
  const concerns = reviews.flatMap((review) => review.concerns);
  const serious = concerns.filter((concern) => concern.serious);
  const details = [
    ...assessment.details,
    ...describeSummaries(reviews),
    ...describeFacts(findFacts(contents), yield* Registry),
    ...describeUnread(contents.unread),
    ...describeNotes(concerns.filter((concern) => !concern.serious)),
    ...describeUnreviewed(unreviewedFiles),
  ];
  const { verdict, headline } =
    serious.length > 0 ? objectTo(reviewed.name, assessment) : admitUnread(assessment, contents);
  return {
    ...assessment,
    verdict,
    headline,
    details: [...serious.map(describeConcern), ...details],
    isReviewed: contents.parts.length > 0 && unreviewedFiles === 0,
    isFullyRead: contents.isFullyRead,
  };
});
