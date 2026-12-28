/** Starts the website on your own computer. */
import { join } from "node:path";
import * as NodeRuntime from "@effect/platform-node/NodeRuntime";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { Effect, Layer, Option, Redacted, Schedule } from "effect";
import type { FileSystem } from "effect";
import type { ChildProcessSpawner } from "effect/process/ChildProcessSpawner";
import type { RateLimiter } from "effect/persistence";
import { claudeProcess } from "../claude-code/claude-process.ts";
import { runningClaude } from "../claude-code/running-claude.ts";
import type { Claude } from "../core/claude.ts";
import { prepare } from "../core/prepare.ts";
import { Checks } from "./checks.ts";
import { claudeApi } from "./claude-api.ts";
import { engine } from "./engine.ts";
import { website } from "./server.ts";
import { localSettings } from "./settings.ts";
import { memoryLimiter } from "./visitor-limits.ts";

const SOURCES_DIR = join(".website-data", "sources");
const PREPARE_EVERY = "1 day";

/** With an API key, Claude is asked through its API. Without one, through Claude Code. */
const chooseClaude = (
  claudeKey: Option.Option<Redacted.Redacted>,
  questionsPerDay: number
): Layer.Layer<
  Claude,
  never,
  RateLimiter.RateLimiter | ChildProcessSpawner | FileSystem.FileSystem
> =>
  Option.match(claudeKey, {
    onSome: (key) => claudeApi({ apiKey: Redacted.value(key), questionsPerDay }),
    onNone: () =>
      claudeProcess(runningClaude(process.env["CLAUDE_PID"])).pipe(
        Layer.tap(() =>
          Effect.logInfo("No ANTHROPIC_API_KEY, so reviews go through Claude Code on this computer")
        )
      ),
  });

const upkeep = Layer.effectDiscard(
  prepare(SOURCES_DIR).pipe(Effect.repeat(Schedule.spaced(PREPARE_EVERY)), Effect.forkScoped)
);

const app = Effect.gen(function* () {
  const { port, claudeKey, questionsPerDay, githubToken } = yield* localSettings;
  return website(port, join(import.meta.dirname, "page")).pipe(
    Layer.provide(Checks.layer),
    Layer.provide(upkeep),
    Layer.provide(engine({ githubToken, dir: SOURCES_DIR })),
    Layer.provide(chooseClaude(claudeKey, questionsPerDay)),
    Layer.provide(memoryLimiter),
    Layer.provide(NodeServices.layer)
  );
}).pipe(Layer.unwrap);

NodeRuntime.runMain(Layer.launch(app));
