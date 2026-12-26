import assert from "node:assert/strict";
import { chmodSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { NodeServices } from "@effect/platform-node";
import { it } from "@effect/vitest";
import { Effect, Layer } from "effect";
import { claudeReviewer } from "../src/claude-code/claude-reviewer.ts";
import { Reviewer } from "../src/core/reviewer.ts";
import type { ReviewRequest, ReviewUnavailable } from "../src/core/reviewer.ts";

const REQUEST: ReviewRequest = {
  name: "handy",
  descriptions: ["handy: Formats tables."],
  texts: [{ path: "SKILL.md", text: "Format the table." }],
  part: { number: 1, of: 1 },
};

/** Stands in for `claude`: its summary is whatever the given expression says about the call. */
const pretendClaude = (summary: string): string => {
  const path = join(mkdtempSync(join(tmpdir(), "claude-")), "claude");
  const answer = `{ is_error: false, structured_output: { summary: ${summary}, concerns: [] } }`;
  writeFileSync(path, `#!/usr/bin/env node\nconsole.log(JSON.stringify(${answer}));\n`);
  chmodSync(path, 0o755);
  return path;
};

const summaryFrom = (command: string): Effect.Effect<string, ReviewUnavailable> =>
  Effect.gen(function* () {
    const { summary } = yield* (yield* Reviewer).review(REQUEST);
    return summary;
  }).pipe(
    Effect.provide(claudeReviewer(Effect.succeed(command)).pipe(Layer.provide(NodeServices.layer)))
  );

it.live("the plugin's reviewer gets no tools and none of the user's settings", () =>
  Effect.gen(function* () {
    const options = yield* summaryFrom(pretendClaude("JSON.stringify(process.argv.slice(2, 12))"));
    assert.match(options, /"--tools","","--setting-sources",""/);
  })
);

it.live("the plugin's reviewer always works at the same effort", () =>
  Effect.gen(function* () {
    const effort = yield* summaryFrom(pretendClaude("process.env.CLAUDE_CODE_EFFORT_LEVEL"));
    assert.equal(effort, "medium");
  })
);
