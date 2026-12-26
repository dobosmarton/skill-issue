import {
  hasProperty2 as hasProperty,
  isShellTool,
  isString
} from "./chunk.js";

// src/claude-code/hook.ts
import { readFileSync } from "node:fs";
var BLOCK = 2;
var STDIN = 0;
var field = (value, name) => hasProperty(value, name) ? value[name] : void 0;
var isUnrelatedCommand = (stdin) => {
  const input = JSON.parse(stdin);
  const tool = field(input, "tool_name");
  const command = field(field(input, "tool_input"), "command");
  const isToolCall = field(input, "hook_event_name") === "PreToolUse";
  const isShellCall = isToolCall && isString(tool) && isShellTool(tool);
  return isShellCall && isString(command) && !/skill/i.test(command);
};
try {
  const stdin = readFileSync(STDIN, "utf8");
  if (!isUnrelatedCommand(stdin)) {
    const { answer } = await import("./main.js");
    process.stdout.write(await answer(stdin));
  }
} catch (error) {
  const reason = error instanceof Error ? error.message : String(error);
  process.stderr.write(`skill-issue could not finish its check: ${reason}`);
  process.exitCode = BLOCK;
}
