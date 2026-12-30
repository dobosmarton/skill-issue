/** Starts the website on your own computer. */
import { join } from "node:path";
import * as NodeRuntime from "@effect/platform-node/NodeRuntime";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { Effect, Layer, Option, Schedule } from "effect";
import type { Config, FileSystem, Path } from "effect";
import type { PlatformError } from "effect/PlatformError";
import { FetchHttpClient } from "effect/http";
import type { HttpClient } from "effect/http";
import type { ChildProcessSpawner } from "effect/process/ChildProcessSpawner";
import { KeyValueStore, Persistence } from "effect/persistence";
import type { RateLimiter } from "effect/persistence";
import { claudeProcess } from "../claude-code/claude-process.ts";
import { runningClaude } from "../claude-code/running-claude.ts";
import type { AiModel } from "../core/ai-model.ts";
import { prepare } from "../core/prepare.ts";
import { Agents } from "./agents/agents.ts";
import { aiGateway } from "./ai-gateway.ts";
import { Checks } from "./checks.ts";
import { codeVersion } from "./code-version.ts";
import { engine } from "./engine.ts";
import { limitQuestions } from "./question-limit.ts";
import { ReportMemory } from "./report-memory.ts";
import { website } from "./server.ts";
import { localSettings } from "./settings.ts";
import { memoryLimiter } from "./visitor-limits.ts";

const SOURCES_DIR = join(".website-data", "sources");
const REPORTS_DIR = join(".website-data", "reports");
const AGENTS_DIR = join(".website-data", "agents");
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

const storageIn = (
  dir: string
): Layer.Layer<Persistence.Persistence, PlatformError, FileSystem.FileSystem | Path.Path> =>
  Persistence.layerKvs.pipe(Layer.provide(KeyValueStore.layerFileSystem(dir)));

const app = Effect.gen(function* () {
  const settings = yield* localSettings;
  const reviewer = Option.isSome(settings.gatewayKey) ? settings.model : "Claude Code";
  const version = `${yield* codeVersion} ${reviewer}`;
  return website(settings.port, join(import.meta.dirname, "page")).pipe(
    Layer.provide(Checks.layer),
    Layer.provide(ReportMemory.layer({ version, storage: storageIn(REPORTS_DIR) })),
    Layer.provide(
      Agents.layer({
        checksPerDay: settings.agentChecksPerDay,
        storage: storageIn(AGENTS_DIR),
        limiter: memoryLimiter,
      })
    ),
    Layer.provide(upkeep),
    Layer.provide(engine({ githubToken: settings.githubToken, dir: SOURCES_DIR })),
    Layer.provide(chooseModel(settings)),
    Layer.provide(memoryLimiter),
    Layer.provide(FetchHttpClient.layer)
  );
}).pipe(Layer.unwrap, Layer.provide(NodeServices.layer));

NodeRuntime.runMain(Layer.launch(app));
