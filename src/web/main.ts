import { join } from "node:path";
import * as NodeRuntime from "@effect/platform-node/NodeRuntime";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { Config, Effect, Layer, Option, Redacted } from "effect";
import type { ChildProcessSpawner } from "effect/process/ChildProcessSpawner";
import { FetchHttpClient } from "effect/http";
import { RateLimiter } from "effect/persistence";
import { claudeReviewer } from "../claude-code/claude-reviewer.ts";
import { runningClaude } from "../claude-code/running-claude.ts";
import { Accounts } from "../core/accounts.ts";
import { Registry } from "../core/registry.ts";
import { Repositories } from "../core/repositories.ts";
import type { Reviewer } from "../core/reviewer.ts";
import { Checks } from "./checks.ts";
import { claudeApiReviewer } from "./claude-api-reviewer.ts";
import { cloneCleaner } from "./clone-cleaner.ts";
import { website } from "./server.ts";

const GIGABYTE = 1_000_000_000;

const settings = Config.all({
  host: Config.String("HOST").pipe(Config.withDefault("127.0.0.1")),
  port: Config.Port("PORT").pipe(Config.withDefault(3000)),
  dataDir: Config.String("DATA_DIR").pipe(Config.withDefault(".website-data")),
  maxCloneGigabytes: Config.Finite("MAX_CLONE_GB").pipe(Config.withDefault(5)),
  reviewsPerDay: Config.Int("REVIEWS_PER_DAY").pipe(Config.withDefault(2_000)),
  apiKey: Config.option(Config.Redacted("ANTHROPIC_API_KEY")),
  githubToken: Config.option(Config.Redacted("GITHUB_TOKEN")),
});

/** With an API key, reviews go through the Claude API. Without one, through Claude Code. */
const chooseReviewer = (
  apiKey: Option.Option<Redacted.Redacted>,
  reviewsPerDay: number
): Layer.Layer<Reviewer, never, RateLimiter.RateLimiter | ChildProcessSpawner> =>
  Option.match(apiKey, {
    onSome: (key) => claudeApiReviewer({ apiKey: Redacted.value(key), reviewsPerDay }),
    onNone: () =>
      claudeReviewer(runningClaude(process.env["CLAUDE_PID"])).pipe(
        Layer.tap(() =>
          Effect.logInfo("No ANTHROPIC_API_KEY, so reviews go through Claude Code on this computer")
        )
      ),
  });

const accountsWith = (token: Option.Option<Redacted.Redacted>): Layer.Layer<Accounts> =>
  Accounts.layer(
    Option.match(token, {
      onSome: (value) => ({ token: Redacted.value(value) }),
      onNone: () => ({}),
    })
  ).pipe(Layer.provide(FetchHttpClient.layer));

const app = Effect.gen(function* () {
  const { host, port, dataDir, maxCloneGigabytes, reviewsPerDay, apiKey, githubToken } =
    yield* settings;
  const cacheDir = join(dataDir, "repos");
  const services = Layer.mergeAll(
    Registry.layer,
    accountsWith(githubToken),
    Repositories.layer({ cacheDir }),
    chooseReviewer(apiKey, reviewsPerDay)
  );
  const cleaner = cloneCleaner(cacheDir, maxCloneGigabytes * GIGABYTE);
  return website({ host, port }, join(import.meta.dirname, "page")).pipe(
    Layer.provide(Checks.layer),
    Layer.provide(cleaner),
    Layer.provide(services),
    Layer.provide(RateLimiter.layer.pipe(Layer.provide(RateLimiter.layerStoreMemory))),
    Layer.provide(NodeServices.layer)
  );
}).pipe(Layer.unwrap);

NodeRuntime.runMain(Layer.launch(app));
