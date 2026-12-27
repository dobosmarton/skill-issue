import { Effect, Option } from "effect";
import { Approvals } from "../core/approvals.ts";
import type { Assessment } from "../core/assessment.ts";
import { acceptInstalled, checkUnit } from "../core/checker.ts";
import { checkInstall } from "../core/install-check.ts";
import { findInstalls } from "../core/install-command.ts";
import {
  CHECK_COMMAND,
  describe,
  describeRemarks,
  describeSetup,
  describeWithHint,
  OWN_PREFIX,
  TRUST_COMMAND,
} from "./explain.ts";
import { denyTool, PASS, passWith, replyToUser } from "./hook-messages.ts";
import type { HookInput, HookOutput, ToolCall, TypedCommand } from "./hook-messages.ts";
import { InstalledSkills } from "./installed-skills.ts";
import { DataDir } from "./services.ts";
import type { Handled, Handling } from "./services.ts";
import { isShellTool } from "./shell-tools.ts";
import { check, trust } from "./user-commands.ts";

/** Skills that ship inside Claude Code, so there are no files to check. */
const BUILT_IN = new Set([
  "claude-api",
  "claude-approvals",
  "code-review",
  "dataviz",
  "debug",
  "eval-builder",
  "fewer-permission-prompts",
  "init",
  "insights",
  "keybindings-help",
  "loop",
  "plugin-authoring",
  "pr-comments",
  "review",
  "run",
  "schedule",
  "security-review",
  "simplify",
  "statusline",
  "update-config",
  "workflow-authoring",
]);
/** Typed commands from these places come with Claude Code, or from an administrator. */
const TRUSTED_SOURCES = new Set(["builtin", "bundled", "policySettings"]);

const ONLY_USER_APPROVES = "only the user can change which skills are approved.";
const ONLY_USER_RUNS = "only the user can run this, by typing it.";
const SHOW_TO_USER = "Only the user can approve it. Show them this message.";
const INSTALL_STOPPED = [
  "Nothing was installed. Show the user this message.",
  "Other skills from the same source can be installed by name with --skill.",
  "To install this one anyway, the user can run the command in their own terminal. It will still be checked before it runs.",
].join("\n");

/** Whether a skill may run, and what the user has to know about it. */
type Decision = Readonly<{ reasonToStop: string | null; remarks: readonly string[] }>;

const stopBecause = (reasonToStop: string): Decision => ({ reasonToStop, remarks: [] });

/**
 * Every place that holds this skill has to pass. It stops at the first that does not: the user can
 * approve any result that is saved, so none may be saved that they were not shown.
 */
const decide = Effect.fnUntraced(function* (name: string, cwd: string): Handling<Decision> {
  const units = yield* (yield* InstalledSkills).locate(name, cwd);
  if (units.length === 0) {
    return stopBecause(
      `cannot find the files of "${name}", so they cannot be checked. It was not run.`
    );
  }
  const passed: Assessment[] = [];
  for (const unit of units) {
    const { assessment } = yield* checkUnit(unit);
    if (assessment === null) continue;
    if (assessment.verdict !== "verified") {
      return stopBecause(describeWithHint(unit.label, assessment));
    }
    passed.push(assessment);
  }
  return { reasonToStop: null, remarks: [...new Set(passed.flatMap(describeRemarks))] };
});

const onSkillTyped = (name: string, cwd: string): Handled<HookOutput> =>
  decide(name, cwd).pipe(
    Effect.map(({ reasonToStop, remarks }) =>
      reasonToStop === null ? passWith(remarks) : replyToUser(reasonToStop)
    )
  );

const onTypedCommand = (input: TypedCommand): Handled<HookOutput> => {
  const { command_name: name, command_args: args = "", command_source: source = "", cwd } = input;
  const isSkill = input.expansion_type === "slash_command" && !TRUSTED_SOURCES.has(source);
  if (!isSkill) return Effect.succeed(PASS);
  if (name === TRUST_COMMAND) return trust(args, cwd);
  if (name === CHECK_COMMAND) return check(args, cwd);
  return onSkillTyped(name, cwd);
};

const onSkillCall = Effect.fnUntraced(function* (name: string, cwd: string): Handling<HookOutput> {
  if (name.startsWith(OWN_PREFIX)) return denyTool(ONLY_USER_RUNS);
  const isOnDisk = (yield* (yield* InstalledSkills).locate(name, cwd)).length > 0;
  if (BUILT_IN.has(name) && !isOnDisk) return PASS;
  const { reasonToStop, remarks } = yield* decide(name, cwd);
  return reasonToStop === null ? passWith(remarks) : denyTool(`${reasonToStop}\n\n${SHOW_TO_USER}`);
});

/** Keeps the agent from approving skills on the user's behalf. */
const touchesApprovals = Effect.fnUntraced(function* (value: string): Handling<boolean> {
  const dataDir = yield* DataDir;
  return (
    value.includes(dataDir) ||
    value.includes(TRUST_COMMAND) ||
    /plugins\/data\/skill-issue/.test(value)
  );
});

const onShellCommand = Effect.fnUntraced(function* (command: string): Handling<HookOutput> {
  if (yield* touchesApprovals(command)) return denyTool(ONLY_USER_APPROVES);
  const results = yield* Effect.forEach(findInstalls(command), checkInstall);
  const problem = results.find((result) => result !== null);
  return problem ? denyTool(`${describe(problem)}\n\n${INSTALL_STOPPED}`) : PASS;
});

const onFileEdit = (path: string): Handled<HookOutput> =>
  touchesApprovals(path).pipe(
    Effect.map((isGuarded) => (isGuarded ? denyTool(ONLY_USER_APPROVES) : PASS))
  );

const onToolCall = ({ tool_name: tool, tool_input: input, cwd }: ToolCall): Handled<HookOutput> => {
  if (tool === "Skill") return onSkillCall((input.skill ?? "").replace(/^\//, ""), cwd);
  if (isShellTool(tool)) return onShellCommand(input.command ?? "");
  return onFileEdit(input.file_path ?? input.notebook_path ?? "");
};

const onSessionStart = Effect.fnUntraced(function* (): Handling<HookOutput> {
  const report = yield* (yield* Approvals).takeSetupReport;
  return Option.match(report, {
    onNone: () => PASS,
    onSome: (systemMessage) => ({ systemMessage }),
  });
});

const setUpOnce = Effect.fnUntraced(function* (cwd: string): Handling<void> {
  const approvals = yield* Approvals;
  if (yield* approvals.isSetUp) return;
  const units = yield* (yield* InstalledSkills).forUser(cwd);
  yield* approvals.markSetUp(describeSetup(yield* acceptInstalled(units)));
});

/** Answers one hook event. */
export const respond = Effect.fnUntraced(function* (input: HookInput): Handling<HookOutput> {
  yield* setUpOnce(input.cwd);
  switch (input.hook_event_name) {
    case "SessionStart":
      return yield* onSessionStart();
    case "UserPromptExpansion":
      return yield* onTypedCommand(input);
    case "PreToolUse":
      return yield* onToolCall(input);
  }
});
