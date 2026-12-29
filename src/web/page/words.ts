import type { Assessment, Verdict } from "../../core/assessment.ts";
import type { Choice } from "../api.ts";
import type { Answer } from "./use-answer.ts";

type Words = Readonly<{ title: string; advice: string }>;

export const VERDICT_TITLES: Readonly<Record<Verdict, string>> = {
  verified: "Does what it says",
  unknown: "Take a closer look",
  blocked: "Don’t install this",
};

const describeVerified = ({ publisher, isReviewed }: Assessment): Words => ({
  title: publisher === undefined ? VERDICT_TITLES.verified : `Published by ${publisher}`,
  advice: isReviewed
    ? "We reviewed what it does, and found nothing serious that its description leaves out."
    : "What it does could not be reviewed just now.",
});

const describeUnknown = ({ isFullyRead }: Assessment): Words =>
  isFullyRead === false
    ? {
        title: "We could not fully read this skill",
        advice: "Try again in a minute. If it stays like this, read its files yourself first.",
      }
    : {
        title: VERDICT_TITLES.unknown,
        advice: "Install it only if you trust its author and agree with what it does.",
      };

export const wordsFor = (assessment: Assessment): Words => {
  switch (assessment.verdict) {
    case "verified":
      return describeVerified(assessment);
    case "unknown":
      return describeUnknown(assessment);
    case "blocked":
      return {
        title: VERDICT_TITLES.blocked,
        advice: "Only go ahead if you know its author and can explain this.",
      };
  }
};

/** A title that names the publisher already says the same, and so does a mark. */
export const needsHeadline = ({ verdict, publisher, mark }: Assessment): boolean =>
  verdict !== "verified" || (publisher === undefined && mark === undefined);

export const titleOf = (answer: Answer): string => {
  switch (answer.kind) {
    case "waiting":
      return answer.title;
    case "report":
      return wordsFor(answer.report.assessment).title;
    case "website":
      return wordsFor(answer.assessment).title;
    case "choices":
      return "Choose a skill";
    case "problem":
      return "Not checked";
  }
};

export const count = (amount: number, noun: string): string =>
  `${amount} ${noun}${amount === 1 ? "" : "s"}`;

export const countKinds = (choices: readonly Choice[]): string => {
  const plugins = choices.filter(({ kind }) => kind === "plugin").length;
  const skills = choices.length - plugins;
  return [skills > 0 && count(skills, "skill"), plugins > 0 && count(plugins, "plugin")]
    .filter((part) => part !== false)
    .join(" and ");
};

export const describePlugin = ({ skillCount }: Choice): string =>
  skillCount > 0 ? `Plugin with ${count(skillCount, "skill")}` : "Plugin";

const DAY_FORMAT = new Intl.DateTimeFormat("en-GB", { dateStyle: "long", timeZone: "UTC" });

/** For example "29 December 2026" for "2026-12-29". */
export const formatDay = (day: string): string => DAY_FORMAT.format(new Date(day));

/** Up to a full stop with a new sentence behind it, so not the one in ".NET", "e.g." or "U.S.". */
const FIRST_SENTENCE = /^.*?(?:(?<!\b\w\.\w)[.!?](?=\s+[^\s\p{Ll}]|$)|[。！？])/u;

/** What follows the first sentence mostly tells an AI when to use the skill. */
export const summarise = (description: string | null): string => {
  const text = (description ?? "").replace(/\s+/g, " ").trim();
  return FIRST_SENTENCE.exec(text)?.[0] ?? (text || "No description");
};
