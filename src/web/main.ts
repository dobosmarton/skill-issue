/** Starts the website on your own computer. */
import { join } from "node:path";
import * as NodeRuntime from "@effect/platform-node/NodeRuntime";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { Effect, Layer, Option, Schedule } from "effect";
import type { Config, FileSystem } from "effect";
import { FetchHttpClient } from "effect/http";
import type { HttpClient } from "effect/http";
import type { ChildProcessSpawner } from "effect/process/ChildProcessSpawner";
import type { RateLimiter } from "effect/persistence";
import { claudeProcess } from "../claude-code/claude-process.ts";
import { runningClaude } from "../claude-code/running-claude.ts";
import type { AiModel } from "../core/ai-model.ts";
import { prepare } from "../core/prepare.ts";
import { aiGateway } from "./ai-gateway.ts";
import { Checks } from "./checks.ts";
import { engine } from "./engine.ts";
import { limitQuestions } from "./question-limit.ts";
import { website } from "./server.ts";
import { localSettings } from "./settings.ts";
import { memoryLimiter } from "./visitor-limits.ts";

const SOURCES_DIR = join(".website-data", "sources");
const PREPARE_EVERY = "1 day";

/** With a key, any model can review. Without one, Haiku does, through Claude Code. */
const chooseModel = ({
  gatewayKey,
  model,
  questionsPerDay,
}: Config.Success<typeof localSettings>): Layer.Layer<
  AiModel,
  never,
  RateLimiter.RateLimiter | HttpClient.HttpClient | ChildProcessSpawner | FileSystem.FileSystem
> =>
  Option.match(gatewayKey, {
    onSome: (apiKey) =>
      limitQuestions(questionsPerDay).pipe(
        Layer.provide(aiGateway({ key: Effect.succeed(apiKey), model }))
      ),
    onNone: () =>
      claudeProcess(runningClaude(process.env["CLAUDE_PID"])).pipe(
        Layer.tap(() =>
          Effect.logInfo("No AI_GATEWAY_API_KEY, so Haiku reviews through your Claude Code")
        )
      ),
  });

const upkeep = Layer.effectDiscard(
  prepare(SOURCES_DIR).pipe(Effect.repeat(Schedule.spaced(PREPARE_EVERY)), Effect.forkScoped)
);

const app = Effect.gen(function* () {
  const settings = yield* localSettings;
  return website(settings.port, join(import.meta.dirname, "page")).pipe(
    Layer.provide(Checks.layer),
    Layer.provide(upkeep),
    Layer.provide(engine({ githubToken: settings.githubToken, dir: SOURCES_DIR })),
    Layer.provide(chooseModel(settings)),
    Layer.provide(memoryLimiter),
    Layer.provide(FetchHttpClient.layer),
    Layer.provide(NodeServices.layer)
  );
}).pipe(Layer.unwrap);

NodeRuntime.runMain(Layer.launch(app));
