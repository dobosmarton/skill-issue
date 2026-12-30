/**
 * Builds the website for Vercel into .vercel/output, in the format that Vercel describes at
 * https://vercel.com/docs/build-output-api. Vercel runs this script for every deployment.
 */
import { join } from "node:path";
import * as NodeRuntime from "@effect/platform-node/NodeRuntime";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { Config, Effect, FileSystem } from "effect";
import { FetchHttpClient } from "effect/http";
import type { PlatformError } from "effect/PlatformError";
import { downloadTranco } from "../src/core/proof/tranco.ts";
import { AGENT_PATHS } from "../src/web/agents/paths.ts";
import { SECURITY_HEADERS } from "../src/web/security-headers.ts";
import { publicSettings, vercelBuildToken } from "../src/web/settings.ts";
import { buildPage, buildServer, ROOT } from "./website-parts.ts";

const OUTPUT = join(ROOT, ".vercel", "output");
const FUNCTION = join(OUTPUT, "functions", "api.func");

const agentRoutes = Object.values(AGENT_PATHS).map((path) => ({
  src: path.replaceAll(".", "\\."),
  dest: "/api",
}));

/** Vercel serves the page itself. The function answers what the page and agents ask. */
const SITE = {
  version: 3,
  routes: [
    { src: "/(.*)", headers: SECURITY_HEADERS, continue: true },
    { handle: "filesystem" },
    { src: "/api/(.*)", dest: "/api" },
    ...agentRoutes,
  ],
};

const FUNCTION_SETTINGS = {
  runtime: "nodejs24.x",
  handler: "index.mjs",
  launcherType: "Nodejs",
  shouldAddHelpers: false,
  supportsResponseStreaming: true,
  /** In seconds. A large plugin can take minutes, and this is the most that the free plan allows. */
  maxDuration: 300,
};

/** Lets a deployment that could not check anything fail, instead of putting it online. */
const requireSettings = Effect.gen(function* () {
  const isOnVercel = yield* Config.Boolean("VERCEL").pipe(Config.withDefault(false));
  if (isOnVercel) yield* Config.all([publicSettings, vercelBuildToken]);
});

const program = Effect.gen(function* () {
  yield* requireSettings;
  const fs = yield* FileSystem.FileSystem;
  const writeJson = (file: string, content: object): Effect.Effect<void, PlatformError> =>
    fs.writeFileString(file, JSON.stringify(content, null, 2));

  yield* fs.remove(OUTPUT, { recursive: true, force: true });
  yield* fs.makeDirectory(FUNCTION, { recursive: true });
  yield* Effect.all(
    [
      Effect.tryPromise(() => buildServer("src/web/vercel/main.ts", join(FUNCTION, "index.mjs"))),
      Effect.tryPromise(() => buildPage(join(OUTPUT, "static"))),
      downloadTranco(join(FUNCTION, "tranco.txt.gz")),
      writeJson(join(FUNCTION, ".vc-config.json"), FUNCTION_SETTINGS),
      writeJson(join(OUTPUT, "config.json"), SITE),
    ],
    { concurrency: "unbounded" }
  );
});

NodeRuntime.runMain(
  program.pipe(Effect.provide(FetchHttpClient.layer), Effect.provide(NodeServices.layer))
);
