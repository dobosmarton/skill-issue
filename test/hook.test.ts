import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "vitest";
import { skill, writeFiles } from "./fixture.ts";

/** Nothing listens there, so every question to the internet fails at once. */
const NO_INTERNET = { NODE_USE_ENV_PROXY: "1", HTTPS_PROXY: "http://127.0.0.1:9" };

/** Runs the installed code in a process of its own, on a computer without internet or Claude. */
const runHook = (
  input: string
): Readonly<{ status: number | null; stdout: string; stderr: string }> => {
  const home = mkdtempSync(join(tmpdir(), "skill-issue-hook-"));
  writeFiles(home, { "project/.claude/skills/new-one/SKILL.md": skill("new-one") });
  const env = {
    ...NO_INTERNET,
    PATH: join(home, "no-programs"),
    HOME: home,
    CLAUDE_CONFIG_DIR: join(home, ".claude"),
    CLAUDE_PLUGIN_DATA: join(home, "data"),
  };
  const hook = join(import.meta.dirname, "..", "plugin", "dist", "hook.js");
  return spawnSync(process.execPath, [hook], {
    input: input.replaceAll("$HOME", home),
    env,
    encoding: "utf8",
  });
};

test("the hook process answers with a denial Claude Code understands", () => {
  const { status, stdout } = runHook(
    '{"hook_event_name":"PreToolUse","tool_name":"Skill","tool_input":{"skill":"new-one"},"cwd":"$HOME/project"}'
  );
  assert.equal(status, 0);
  const { permissionDecision, permissionDecisionReason } = JSON.parse(stdout).hookSpecificOutput;
  assert.equal(permissionDecision, "deny");
  assert.match(permissionDecisionReason, /Nothing shows where new-one comes from/);
});

test("a failure inside the hook blocks instead of letting the skill run", () => {
  const { status, stderr } = runHook("not json");
  assert.equal(status, 2);
  assert.match(stderr, /could not finish its check/);
});

test("unrelated shell commands pass without doing any work", () => {
  const { status, stdout } = runHook(
    '{"hook_event_name":"PreToolUse","tool_name":"Bash","tool_input":{"command":"ls -la"},"cwd":"$HOME"}'
  );
  assert.deepEqual([status, stdout], [0, ""]);
});

test("the agent cannot write an approval through a redirect", () => {
  const command = "echo {} > $HOME/.claude/plugins/data/skill-issue-x/approved/a.json";
  const { stdout } = runHook(
    JSON.stringify({
      hook_event_name: "PreToolUse",
      tool_name: "Bash",
      tool_input: { command },
      cwd: "$HOME",
    })
  );
  assert.equal(JSON.parse(stdout).hookSpecificOutput.permissionDecision, "deny");
});

test("the installed code is exactly what the source builds", () => {
  const root = join(import.meta.dirname, "..");
  const fresh = mkdtempSync(join(tmpdir(), "skill-issue-build-"));
  const { status } = spawnSync(process.execPath, [join(root, "scripts", "build.ts"), fresh]);
  assert.equal(status, 0);
  const shipped = join(root, "plugin", "dist");
  assert.deepEqual(readdirSync(fresh).sort(), readdirSync(shipped).sort());
  readdirSync(fresh).forEach((file) => {
    const isSame = readFileSync(join(fresh, file)).equals(readFileSync(join(shipped, file)));
    assert.ok(isSame, `${file} is out of date: run npm run build`);
  });
});
