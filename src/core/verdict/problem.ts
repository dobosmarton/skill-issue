import { introduce } from "./evidence.ts";
import type { Evidence } from "./evidence.ts";

/** A reason why a skill is not green. */
export type Problem = Readonly<{
  verdict: "unknown" | "blocked";
  /** The whole result in one sentence, for when this is the most important problem. */
  headline: string;
  /** The same in short, for when another problem is more important. */
  summary: string;
  details: readonly string[];
}>;

/** Looks for one kind of problem. Null when there is none. */
export type Check = (evidence: Evidence) => Problem | null;

export const blocked = (headline: string, details: readonly string[]): Problem => ({
  verdict: "blocked",
  headline,
  summary: headline,
  details,
});

const toSummary = (finding: string): string =>
  `${finding.charAt(0).toUpperCase()}${finding.slice(1)}.`;

/** `finding` continues a sentence such as "notes is published by Stripe, but …". */
export const questioned = (
  evidence: Evidence,
  finding: string,
  details: readonly string[] = []
): Problem => {
  const link = evidence.provenance.source === null ? "and" : "but";
  return {
    verdict: "unknown",
    headline: `${introduce(evidence)}, ${link} ${finding}.`,
    summary: toSummary(finding),
    details,
  };
};
