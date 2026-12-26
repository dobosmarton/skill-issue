import { Effect, Option } from "effect";
import { Approvals } from "../core/approvals.ts";
import { checkUnit, inspectUnit } from "../core/checker.ts";
import type { Unit } from "../core/checker.ts";
import { readSkillFiles } from "../core/skill-files.ts";
import { CHECK_COMMAND, describe, describeWithHint, TRUST_COMMAND } from "./explain.ts";
import { replyToUser } from "./hook-messages.ts";
import type { HookOutput } from "./hook-messages.ts";
import { InstalledSkills } from "./installed-skills.ts";
import type { Handled, Handling } from "./services.ts";

const REPORT_CONCURRENCY = 2;

/** Runs a command for every place that holds the named skill, and shows the user the result. */
const replyAbout = Effect.fnUntraced(function* (
  command: string,
  name: string | undefined,
  cwd: string,
  answerFor: (units: readonly Unit[]) => Handled<string>
): Handling<HookOutput> {
  if (!name) return replyToUser(`which skill? Type: /${command} <name>`);
  const units = yield* (yield* InstalledSkills).locate(name, cwd);
  if (units.length === 0) return replyToUser(`no skill or plugin called "${name}" was found.`);
  return replyToUser(yield* answerFor(units));
});

const trustAlways = Effect.fnUntraced(function* ({ label, path }: Unit): Handling<string> {
  yield* (yield* Approvals).alwaysApprove(path, label);
  return `${label} will always be allowed, even when it changes (${path}).`;
});

/** An approval only counts for a result the user could already see, for exactly these files. */
const trustThisVersion = Effect.fnUntraced(function* (
  unit: Unit,
  options: ReadonlySet<string>
): Handling<string> {
  const { label, path, managed } = unit;
  const approvals = yield* Approvals;
  const { fingerprint } = yield* readSkillFiles(path);
  const alreadyApproved = `${label} is already approved.`;
  if (managed || (yield* approvals.isApproved(fingerprint, path))) return alreadyApproved;

  const seen = Option.getOrNull(yield* approvals.lastResult(fingerprint));
  if (seen === null) {
    const { assessment } = yield* checkUnit(unit);
    if (!assessment || assessment.verdict === "verified") return alreadyApproved;
    return describeWithHint(label, assessment, "Nothing is approved yet. ");
  }
  const needsOverride = seen.verdict === "blocked" && !options.has("--anyway");
  if (needsOverride) return describeWithHint(label, seen);

  yield* approvals.approve(fingerprint, label, "user");
  return `approved ${label}. If its files change, it will be checked again.\n${describe(seen)}`;
});

/** Answers `/skill-issue:trust <name> [--anyway | --always]`. */
export const trust = (args: string, cwd: string): Handled<HookOutput> => {
  const words = args.split(/\s+/).filter(Boolean);
  const options = new Set(words.filter((word) => word.startsWith("--")));
  const name = words.find((word) => !options.has(word));
  const trustUnit = (unit: Unit): Handled<string> =>
    options.has("--always") ? trustAlways(unit) : trustThisVersion(unit, options);
  return replyAbout(TRUST_COMMAND, name, cwd, (units) =>
    Effect.forEach(units, trustUnit).pipe(Effect.map((answers) => answers.join("\n")))
  );
};

/** Approved skills are looked at again too, so the user sees who published them. */
const reportOn = Effect.fnUntraced(function* (unit: Unit): Handling<string> {
  const { label, path, managed } = unit;
  if (managed) return `${label} is managed by your Claude account or administrator.`;
  const approvals = yield* Approvals;
  const { assessment, fingerprint } = yield* inspectUnit(unit);
  if (assessment.verdict === "verified") return describe(assessment);
  if (yield* approvals.isApproved(fingerprint, path)) {
    return `${describe(assessment)}\n\nYou have already accepted this version.`;
  }
  yield* approvals.saveResult(fingerprint, assessment);
  return describeWithHint(label, assessment);
});

const reportOnAll = Effect.fnUntraced(function* (
  name: string,
  units: readonly Unit[]
): Handling<string> {
  const reports = yield* Effect.forEach(units, reportOn, { concurrency: REPORT_CONCURRENCY });
  if (units.length === 1) return reports.join("");
  const located = units.map((unit, index) => `${unit.path}\n${reports[index]}`);
  return [`"${name}" exists in ${units.length} places.`, ...located].join("\n\n");
});

/** Answers `/skill-issue:check <name>`. */
export const check = (args: string, cwd: string): Handled<HookOutput> => {
  const name = args.trim();
  return replyAbout(CHECK_COMMAND, name, cwd, (units) => reportOnAll(name, units));
};
