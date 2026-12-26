import { readFileSync } from "node:fs";
import { hasProperty, isString } from "effect/Predicate";
import { isShellTool } from "./shell-tools.ts";

/** Exit code 2 blocks the action, so any failure here stops the skill instead of letting it run. */
const BLOCK = 2;
const STDIN = 0;

const field = (value: unknown, name: string): unknown =>
  hasProperty(value, name) ? value[name] : undefined;

/**
 * This hook sees every shell command. Most have nothing to do with skills and must not wait, so
 * they are let through before anything else is loaded.
 */
const isUnrelatedCommand = (stdin: string): boolean => {
  const input: unknown = JSON.parse(stdin);
  const tool = field(input, "tool_name");
  const command = field(field(input, "tool_input"), "command");
  const isToolCall = field(input, "hook_event_name") === "PreToolUse";
  const isShellCall = isToolCall && isString(tool) && isShellTool(tool);
  return isShellCall && isString(command) && !/skill/i.test(command);
};

try {
  const stdin = readFileSync(STDIN, "utf8");
  if (!isUnrelatedCommand(stdin)) {
    const { answer } = await import("./main.ts");
    process.stdout.write(await answer(stdin));
  }
} catch (error) {
  const reason = error instanceof Error ? error.message : String(error);
  process.stderr.write(`skill-issue could not finish its check: ${reason}`);
  process.exitCode = BLOCK;
}
