import type { Assessment } from "../core/assessment.ts";
import type { Baseline } from "../core/checker.ts";

/** Commands that skill-issue answers itself. */
export const OWN_PREFIX = "skill-issue:";
export const TRUST_COMMAND = `${OWN_PREFIX}trust`;
export const CHECK_COMMAND = `${OWN_PREFIX}check`;

export const describe = ({ headline, details }: Assessment): string =>
  [headline, ...details.map((line) => `  - ${line}`)].join("\n");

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
  const fromCompany = accepted.filter((unit) => unit.isFromCompany);
  return [
    `skill-issue is on. It found ${baseline.length} skills and plugins you already had.`,
    `${accepted.length} were accepted as they are (${fromCompany.length} are recorded as coming from a known company). They were not checked further.`,
    ...(pending.length > 0
      ? [`Checked at next use, because they name a company: ${pending.join(", ")}.`]
      : []),
    `New or changed skills are checked before they run. To check one now, type /${CHECK_COMMAND} <name>.`,
  ].join("\n");
};
