import { join } from "node:path";
import * as NodeRuntime from "@effect/platform-node/NodeRuntime";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { Config, Effect, Layer, Option, Redacted, Schedule } from "effect";
import type { FileSystem } from "effect";
import type { ChildProcessSpawner } from "effect/process/ChildProcessSpawner";
import { RateLimiter } from "effect/persistence";
import { claudeProcess } from "../claude-code/claude-process.ts";
import { runningClaude } from "../claude-code/running-claude.ts";
import type { Claude } from "../core/claude.ts";
import { outsideWorld } from "../core/outside-world.ts";
import { prepare } from "../core/prepare.ts";
import { Repositories } from "../core/repositories.ts";
import { Reviewer } from "../core/reviewer.ts";
import { Checks } from "./checks.ts";
import { claudeApi } from "./claude-api.ts";
import { cloneCleaner } from "./clone-cleaner.ts";
import { website } from "./server.ts";

const GIGABYTE = 1_000_000_000;
const PREPARE_EVERY = "1 day";

const settings = Config.all({
  host: Config.String("HOST").pipe(Config.withDefault("127.0.0.1")),
  port: Config.Port("PORT").pipe(Config.withDefault(3000)),
  dataDir: Config.String("DATA_DIR").pipe(Config.withDefault(".website-data")),
  maxCloneGigabytes: Config.Finite("MAX_CLONE_GB").pipe(Config.withDefault(5)),
  questionsPerDay: Config.Int("QUESTIONS_PER_DAY").pipe(Config.withDefault(2_000)),
  apiKey: Config.option(Config.Redacted("ANTHROPIC_API_KEY")),
  githubToken: Config.option(Config.Redacted("GITHUB_TOKEN")),
});

/** With an API key, Claude is asked through its API. Without one, through Claude Code. */
const chooseClaude = (
  apiKey: Option.Option<Redacted.Redacted>,
  questionsPerDay: number
): Layer.Layer<
  Claude,
  never,
  RateLimiter.RateLimiter | ChildProcessSpawner | FileSystem.FileSystem
> =>
  Option.match(apiKey, {
    onSome: (key) => claudeApi({ apiKey: Redacted.value(key), questionsPerDay }),
    onNone: () =>
      claudeProcess(runningClaude(process.env["CLAUDE_PID"])).pipe(
        Layer.tap(() =>
          Effect.logInfo("No ANTHROPIC_API_KEY, so reviews go through Claude Code on this computer")
        )
      ),
  });

const publisherSources = (
  dir: string,
  token: Option.Option<Redacted.Redacted>
): ReturnType<typeof outsideWorld> => {
  const options = { dir, majesticFile: join(import.meta.dirname, "majestic.txt.gz") };
  return outsideWorld(
    Option.match(token, {
      onSome: (value) => ({ ...options, githubToken: Redacted.value(value) }),
      onNone: () => options,
    })
  );
};

const app = Effect.gen(function* () {
  const { host, port, dataDir, maxCloneGigabytes, questionsPerDay, apiKey, githubToken } =
    yield* settings;
  const cacheDir = join(dataDir, "repos");
  const sourcesDir = join(dataDir, "sources");
  const services = Layer.mergeAll(
    publisherSources(sourcesDir, githubToken),
    Repositories.layer({ cacheDir }),
    Reviewer.layer.pipe(Layer.provide(chooseClaude(apiKey, questionsPerDay)))
  );
  const upkeep = Layer.mergeAll(
    cloneCleaner(cacheDir, maxCloneGigabytes * GIGABYTE),
    Layer.effectDiscard(
      prepare(sourcesDir).pipe(Effect.repeat(Schedule.spaced(PREPARE_EVERY)), Effect.forkScoped)
    )
  );
  return website({ host, port }, join(import.meta.dirname, "page")).pipe(
    Layer.provide(Checks.layer),
    Layer.provide(upkeep),
    Layer.provide(services),
    Layer.provide(RateLimiter.layer.pipe(Layer.provide(RateLimiter.layerStoreMemory))),
    Layer.provide(NodeServices.layer)
  );
}).pipe(Layer.unwrap);

NodeRuntime.runMain(Layer.launch(app));
