import type { Assessment, ProblemKind } from "../assessment.ts";
import { isReviewed } from "../behaviour.ts";
import { joinWords } from "../wording.ts";
import {
  kindsOf,
  missingPrograms,
  noDescription,
  noReview,
  seriousConcern,
  tooLargeForReview,
  unconfirmedConcern,
  unexcusedDangers,
  unreadableCode,
  unreadFiles,
} from "./content-problems.ts";
import { describeEvidence } from "./details.ts";
import { introduce, publisherOf } from "./evidence.ts";
import type { Evidence } from "./evidence.ts";
import {
  falseClaim,
  findMark,
  imitation,
  nameOfCompany,
  otherAuthor,
  unconfirmedCompany,
} from "./name-problems.ts";
import type { Check } from "./problem.ts";
import {
  changedCopy,
  downloadedPackages,
  editedOriginal,
  unconfirmedSource,
  unknownSource,
} from "./source-problems.ts";

/** Everything that keeps a skill from being green: what can make it red first. */
const CHECKS: readonly (readonly [ProblemKind, Check])[] = [
  ["edited original", editedOriginal],
  ["changed copy", changedCopy],
  ["false claim", falseClaim],
  ["imitation", imitation],
  ["serious concern", seriousConcern],
  ["unconfirmed concern", unconfirmedConcern],
  ["unread files", unreadFiles],
  ["too large", tooLargeForReview],
  ["unknown source", unknownSource],
  ["unconfirmed source", unconfirmedSource],
  ["downloaded packages", downloadedPackages],
  ["unconfirmed company", unconfirmedCompany],
  ["name of a company", nameOfCompany],
  ["unreadable code", unreadableCode],
  ["missing programs", missingPrograms],
  ["undescribed danger", unexcusedDangers],
  ["no description", noDescription],
  ["other author", otherAuthor],
  ["no review", noReview],
];

const describeFine = (evidence: Evidence): string => {
  const { owner } = evidence.provenance.source ?? {};
  const introduction = `${introduce(evidence)}.`;
  return owner?.account.isPersonal ? `${introduction} No company is behind it.` : introduction;
};

const describeAdmission = ({ subject, behaviour }: Evidence): string | null => {
  const { stated } = behaviour.excused;
  if (stated.length === 0) return null;
  return `${subject.name} ${joinWords(kindsOf(stated))}, as its description says.`;
};

/**
 * Decides about a skill. It is green when its author is who it says, when it does nothing serious
 * or dangerous that its description leaves out, and when all of that could be checked.
 */
export const conclude = (evidence: Evidence, wellKnownHosts: ReadonlySet<string>): Assessment => {
  const found = CHECKS.flatMap(([kind, check]) => {
    const problem = check(evidence);
    return problem === null ? [] : [{ kind, ...problem }];
  });
  const [main, ...others] = found;
  const { unexcused, excused } = evidence.behaviour;
  const publisher = publisherOf(evidence);
  const mark = findMark(evidence);
  const admission = main === undefined ? describeAdmission(evidence) : null;
  return {
    verdict: main?.verdict ?? "verified",
    headline: main?.headline ?? describeFine(evidence),
    details: [
      ...(main?.details ?? []),
      ...others.flatMap(({ summary, details }) => [summary, ...details]),
      ...describeEvidence(evidence, wellKnownHosts),
    ],
    problems: found.map(({ kind }) => kind),
    dangers: kindsOf([...unexcused, ...excused.stated]),
    ...(publisher === null ? {} : { publisher: publisher.name }),
    ...(mark === null ? {} : { mark }),
    ...(admission === null ? {} : { admission }),
    isReviewed: isReviewed(evidence.behaviour),
    isFullyRead: evidence.behaviour.isFullyRead,
  };
};
