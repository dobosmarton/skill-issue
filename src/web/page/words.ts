import type { Assessment } from "../../core/assessment.ts";
import type { Choice } from "../api.ts";
import type { Answer } from "./find-answer.ts";

type Words = Readonly<{ title: string; advice: string }>;

export const wordsFor = ({ verdict, publisher, notPublishedBy, isReviewed }: Assessment): Words => {
  if (verdict === "blocked") {
    return {
      title: "Don’t install this",
      advice: "Only go ahead if you know its author and can explain this.",
    };
  }
  if (verdict === "verified") {
    return {
      title: `Published by ${publisher ?? "a known company"}`,
      advice: isReviewed
        ? "We also reviewed what it does, and found nothing serious that its description leaves out."
        : "What it does could not be reviewed just now.",
    };
  }
  const advice = "Install it only if you trust its author and agree with what it does.";
  if (notPublishedBy !== undefined) return { title: `Not published by ${notPublishedBy}`, advice };
  return publisher
    ? { title: "Take a closer look", advice: "Install it only if you agree with this." }
    : { title: "Unknown publisher", advice: `No company we know published it. ${advice}` };
};

/** Otherwise the title already says the same. */
export const needsHeadline = ({ verdict, publisher }: Assessment): boolean =>
  verdict === "blocked" || (verdict === "unknown" && publisher !== undefined);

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
