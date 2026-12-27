import { Schema } from "effect";
import { OptionalText } from "./config-files.ts";

const SessionStart = Schema.Struct({
  hook_event_name: Schema.Literal("SessionStart"),
  cwd: Schema.String,
});

const TypedCommand = Schema.Struct({
  hook_event_name: Schema.Literal("UserPromptExpansion"),
  cwd: Schema.String,
  expansion_type: Schema.String,
  command_name: Schema.String,
  command_args: OptionalText,
  command_source: OptionalText,
});
export type TypedCommand = typeof TypedCommand.Type;

const ToolCall = Schema.Struct({
  hook_event_name: Schema.Literal("PreToolUse"),
  cwd: Schema.String,
  tool_name: Schema.String,
  tool_input: Schema.Struct({
    skill: OptionalText,
    command: OptionalText,
    file_path: OptionalText,
    notebook_path: OptionalText,
  }),
});
export type ToolCall = typeof ToolCall.Type;

/** What Claude Code sends on stdin. An unexpected shape is an error, which blocks the action. */
export const HookInput = Schema.Union([SessionStart, TypedCommand, ToolCall]);
export type HookInput = typeof HookInput.Type;

export type HookOutput = Readonly<{
  systemMessage?: string;
  decision?: "block";
  reason?: string;
  hookSpecificOutput?: Readonly<{
    hookEventName: "PreToolUse";
    permissionDecision: "deny";
    permissionDecisionReason: string;
  }>;
}>;

export const PASS: HookOutput = {};

/** Lets the action go on, and tells the user something about it. */
export const passWith = (remarks: readonly string[]): HookOutput =>
  remarks.length === 0 ? PASS : { systemMessage: `skill-issue: ${remarks.join(" ")}` };

/** Stops something the agent wants to do. The agent reads the reason. */
export const denyTool = (reason: string): HookOutput => ({
  hookSpecificOutput: {
    hookEventName: "PreToolUse",
    permissionDecision: "deny",
    permissionDecisionReason: `skill-issue: ${reason}`,
  },
});

/** Answers something the user typed, instead of passing it on to Claude. */
export const replyToUser = (message: string): HookOutput => ({
  decision: "block",
  reason: `skill-issue: ${message}`,
});
