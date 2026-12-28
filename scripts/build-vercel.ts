/**
 * Builds the website for Vercel into .vercel/output, in the format that Vercel describes at
 * https://vercel.com/docs/build-output-api. Vercel runs this script for every deployment.
 */
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import * as NodeRuntime from "@effect/platform-node/NodeRuntime";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { Config, Effect } from "effect";
import { FetchHttpClient } from "effect/http";
import { downloadTranco } from "../src/core/proof/tranco.ts";
import { SECURITY_HEADERS } from "../src/web/security-headers.ts";
import { publicSettings } from "../src/web/settings.ts";
import { buildPage, bundleServer, copyMajestic, ROOT } from "./website-parts.ts";

const OUTPUT = join(ROOT, ".vercel", "output");
const FUNCTION = join(OUTPUT, "functions", "api.func");

/** Vercel serves the page itself, and asks the function about everything under /api. */
const SITE = {
  version: 3,
  routes: [
    { src: "/(.*)", headers: SECURITY_HEADERS, continue: true },
    { handle: "filesystem" },
    { src: "/api/(.*)", dest: "/api" },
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

const writeJson = (file: string, content: object): void =>
  writeFileSync(file, JSON.stringify(content, null, 2));

/** Lets a deployment without its keys fail, instead of putting a page online that cannot check. */
const requireKeys = Effect.gen(function* () {
  const isOnVercel = yield* Config.Boolean("VERCEL").pipe(Config.withDefault(false));
  if (isOnVercel) yield* publicSettings;
});

const buildParts = Effect.promise(async () => {
  await Promise.all([
    bundleServer("src/web/vercel/main.ts", join(FUNCTION, "index.mjs")),
    buildPage(join(OUTPUT, "static")),
  ]);
});

const program = Effect.gen(function* () {
  yield* requireKeys;
  rmSync(OUTPUT, { recursive: true, force: true });
  mkdirSync(FUNCTION, { recursive: true });
  yield* Effect.all([buildParts, downloadTranco(join(FUNCTION, "tranco.txt.gz"))], {
    concurrency: "unbounded",
  });
  copyMajestic(FUNCTION);
  writeJson(join(FUNCTION, ".vc-config.json"), FUNCTION_SETTINGS);
  writeJson(join(OUTPUT, "config.json"), SITE);
});

NodeRuntime.runMain(
  program.pipe(Effect.provide(FetchHttpClient.layer), Effect.provide(NodeServices.layer))
);
