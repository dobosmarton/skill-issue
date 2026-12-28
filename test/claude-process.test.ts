import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { NodeServices } from "@effect/platform-node";
import { it } from "@effect/vitest";
import { Effect, Layer, Schema } from "effect";
import { claudeProcess } from "../src/claude-code/claude-process.ts";
import { AiModel } from "../src/core/ai-model.ts";
import type { AiModelUnavailable } from "../src/core/ai-model.ts";

const QUESTION = {
  instructions: "Answer in one word.",
  prompt: "What is this?",
  jsonSchema: { type: "object" },
  answer: Schema.Struct({ word: Schema.String }),
};

/** Stands in for `claude`: prints whatever this expression gives. */
const pretendClaude = (output: string): string => {
  const path = join(mkdtempSync(join(tmpdir(), "claude-")), "claude");
  writeFileSync(path, `#!/usr/bin/env node\nconsole.log(JSON.stringify(${output}));\n`);
  chmodSync(path, 0o755);
  return path;
};
const answering = (word: string): string =>
  pretendClaude(`{ is_error: false, structured_output: { word: ${word} } }`);

const askThrough = (command: string): Effect.Effect<string, AiModelUnavailable> =>
  AiModel.pipe(
    Effect.flatMap((claude) => claude.ask(QUESTION)),
    Effect.map(({ word }) => word),
    Effect.provide(claudeProcess(Effect.succeed(command)).pipe(Layer.provide(NodeServices.layer)))
  );

it.live("Claude Code: it gets no tools and none of the user's settings", () =>
  Effect.gen(function* () {
    const options = yield* askThrough(answering("JSON.stringify(process.argv.slice(2))"));
    assert.match(options, /"--tools","","--setting-sources",""/);
  })
);

it.live("Claude Code: it starts in an empty folder, which is gone afterwards", () =>
  Effect.gen(function* () {
    const files = 'process.cwd() + " " + require("fs").readdirSync(".").length';
    const [folder = "", count] = (yield* askThrough(answering(files))).split(" ");
    assert.equal(count, "0");
    assert.notEqual(folder, realpathSync(tmpdir()));
    assert.equal(existsSync(folder), false);
  })
);

it.live("Claude Code: it always works at the same effort", () =>
  Effect.gen(function* () {
    const effort = yield* askThrough(answering("process.env.CLAUDE_CODE_EFFORT_LEVEL"));
    assert.equal(effort, "medium");
  })
);

it.live("Claude Code: it reads the question from its input, not from its arguments", () =>
  Effect.gen(function* () {
    const input = yield* askThrough(answering('require("fs").readFileSync(0, "utf8")'));
    assert.equal(input, QUESTION.prompt);
  })
);

it.live("Claude Code: an error, another shape or a missing program is no answer", () =>
  Effect.gen(function* () {
    const commands = [
      pretendClaude('{ is_error: true, structured_output: { word: "x" } }'),
      pretendClaude("{ is_error: false }"),
      answering("7"),
      "/nowhere/claude",
    ];
    const problems = yield* Effect.forEach(commands, (command) => Effect.flip(askThrough(command)));
    assert.deepEqual(new Set(problems.map(({ _tag }) => _tag)), new Set(["AiModelUnavailable"]));
  })
);
