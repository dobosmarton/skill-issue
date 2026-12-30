import { isReviewed } from "../behaviour.ts";
import type { DangerKind } from "../danger-kind.ts";
import { isUnreadable } from "../dangers.ts";
import type { Danger } from "../dangers.ts";
import type { Concern } from "../reviewer.ts";
import { toSentence } from "../untrusted-text.ts";
import { joinWords, listSome } from "../wording.ts";
import { introduce, publisherOf } from "./evidence.ts";
import type { Evidence } from "./evidence.ts";
import { isAboutPublisher } from "./name-problems.ts";
import { blocked, questioned } from "./problem.ts";
import type { Check } from "./problem.ts";

const MAX_LINE = 120;
const MAX_LINES = 5;

export const describeConcern = ({ what, file }: Concern): string =>
  `${what.replace(/\.$/, "")} (${file ?? "place not confirmed"}).`;

export const kindsOf = (dangers: readonly Danger[]): readonly DangerKind[] => [
  ...new Set(dangers.map(({ kind }) => kind)),
];

const describeDanger = ({ kind, file, line }: Danger): string =>
  line === "" ? `It ${kind} (${file}).` : `It ${kind}, in ${file}: ${toSentence(line, MAX_LINE)}`;

const describeDangers = (dangers: readonly Danger[]): readonly string[] => {
  const hidden = dangers.length - MAX_LINES;
  return [
    ...dangers.slice(0, MAX_LINES).map(describeDanger),
    ...(hidden > 0 ? [`${hidden} more lines like these were left out.`] : []),
  ];
};

const objectionsIn = ({ behaviour }: Evidence): readonly Concern[] =>
  behaviour.reviews.flatMap(({ concerns }) => concerns).filter(({ serious }) => serious);

/**
 * A review also objects to harmless things now and then. It is therefore not enough to block what
 * an established company says about itself, and the user decides. About somebody else's product, a
 * company is a stranger like any other.
 */
export const seriousConcern: Check = (evidence) => {
  const serious = objectionsIn(evidence).filter(({ file }) => file !== null);
  if (serious.length === 0) return null;
  const finding = "it does things its description does not mention";
  const details = serious.map(describeConcern);
  return isAboutPublisher(evidence)
    ? questioned(evidence, finding, details)
    : blocked(`${introduce(evidence)}, and ${finding}.`, details);
};

/** Not proven, so not red. But a review with an open objection is not a clean one. */
export const unconfirmedConcern: Check = (evidence) => {
  const unconfirmed = objectionsIn(evidence).filter(({ file }) => file === null);
  if (unconfirmed.length === 0) return null;
  const finding = "the review objects to something that could not be found in its files";
  return questioned(evidence, finding, unconfirmed.map(describeConcern));
};

/** Who published a skill says nothing about files that nobody could read. */
export const unreadFiles: Check = (evidence) => {
  const { isReadable, isFullyRead } = evidence.behaviour;
  if (isFullyRead) return null;
  return questioned(evidence, isReadable ? "not all of it could be read" : "it could not be read");
};

/** An established company's skill may run without a review, so also without a complete one. */
export const tooLargeForReview: Check = (evidence) => {
  const { tooLarge } = evidence.behaviour;
  if (tooLarge.length === 0 || publisherOf(evidence) !== null) return null;
  return questioned(evidence, "it is too large to review completely", [
    `Nobody has looked closely at ${listSome(tooLarge)}.`,
  ]);
};

export const missingPrograms: Check = (evidence) => {
  const { missing } = evidence.behaviour;
  if (missing.length === 0) return null;
  return questioned(evidence, "it runs programs that it does not contain", [
    `Nobody can say what these do: ${listSome(missing)}.`,
  ]);
};

/** Whoever published it, and whatever the review says: a reviewer cannot read it either. */
export const unreadableCode: Check = (evidence) => {
  const dangers = evidence.behaviour.unexcused.filter(isUnreadable);
  if (dangers.length === 0) return null;
  const finding = `it ${joinWords(kindsOf(dangers))}, so nobody can say what it does`;
  return questioned(evidence, finding, describeDangers(dangers));
};

/** For an established company the review decides, if there is one. */
export const unexcusedDangers: Check = (evidence) => {
  const { behaviour } = evidence;
  const dangers = behaviour.unexcused.filter((danger) => !isUnreadable(danger));
  const isLeftToReview = publisherOf(evidence) !== null && isReviewed(behaviour);
  if (dangers.length === 0 || isLeftToReview) return null;
  const finding = `its description does not say that it ${joinWords(kindsOf(dangers))}`;
  return questioned(evidence, finding, describeDangers(dangers));
};

export const noDescription: Check = (evidence) => {
  const { subject, behaviour } = evidence;
  const isDescribed = subject.self.some(({ description }) => description);
  // An unread file may hold the description. That is a problem of its own.
  if (isDescribed || !behaviour.isFullyRead || publisherOf(evidence) !== null) return null;
  return questioned(evidence, "it has no description, so nothing says what it promises");
};

export const noReview: Check = (evidence) => {
  if (evidence.behaviour.unreviewedFiles === 0 || publisherOf(evidence) !== null) return null;
  return questioned(evidence, "the AI model could not be reached to review what it does");
};
