import type { Assessment } from "../core/assessment.ts";
import type { Baseline } from "../core/checker.ts";

/** Commands that skill-issue answers itself. */
export const OWN_PREFIX = "skill-issue:";
export const TRUST_COMMAND = `${OWN_PREFIX}trust`;
export const CHECK_COMMAND = `${OWN_PREFIX}check`;

/** What the user should know even about a skill that may run. */
export const describeRemarks = ({ mark, admission }: Assessment): readonly string[] =>
  [mark?.text, admission].filter((remark) => remark !== undefined);

export const describe = (assessment: Assessment): string =>
  [
    assessment.headline,
    ...describeRemarks(assessment),
    ...assessment.details.map((line) => `  - ${line}`),
  ].join("\n");

const approvalHint = (label: string, { verdict }: Assessment): string =>
  verdict === "blocked"
    ? `If you are sure it is safe, type: /${TRUST_COMMAND} ${label} --anyway`
    : `If you trust it, type: /${TRUST_COMMAND} ${label}`;

/** `note` comes between the findings and the command that approves the skill. */
export const describeWithHint = (label: string, assessment: Assessment, note = ""): string =>
  `${describe(assessment)}\n\n${note}${approvalHint(label, assessment)}`;

/** Shown once, in the first session with skill-issue. */
export const describeSetup = (baseline: readonly Baseline[]): string => {
  const accepted = baseline.filter((unit) => unit.isAccepted);
  const pending = baseline.filter((unit) => !unit.isAccepted).map((unit) => unit.label);
  return [
    `skill-issue is on. It found ${baseline.length} skills and plugins you already had.`,
    `${accepted.length} were accepted as they are, without a check.`,
    ...(pending.length > 0
      ? [`Checked at next use, because they say they are from a company: ${pending.join(", ")}.`]
      : []),
    `New or changed skills are checked before they run. To check one now, type /${CHECK_COMMAND} <name>.`,
  ].join("\n");
};
