import { join } from "node:path";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { Effect, Layer, Schema } from "effect";
import type { PlatformError } from "effect/PlatformError";
import { Approvals } from "../core/approvals.ts";
import { prepare } from "../core/prepare.ts";
import { Repositories } from "../core/repositories.ts";
import type { RepositoryOptions } from "../core/repositories.ts";
import { Reviewer } from "../core/reviewer.ts";
import { claudeProcess } from "./claude-process.ts";
import { HookInput } from "./hook-messages.ts";
import { InstalledSkills } from "./installed-skills.ts";
import { defaultDataDir, defaultPlaces, publisherSources, sourcesDir } from "./places.ts";
import type { Places } from "./places.ts";
import { respond } from "./respond.ts";
import { runningClaude } from "./running-claude.ts";
import { DataDir } from "./services.ts";

type Setup = Readonly<{
  places: Places;
  dataDir: string;
  urlFor?: RepositoryOptions["urlFor"];
}>;
type LocalServices =
  Approvals | Repositories | InstalledSkills | DataDir | NodeServices.NodeServices;

/** Everything on this computer. Tests replace the rest: the sources on the internet and Claude. */
export const servicesFor = ({
  places,
  dataDir,
  urlFor,
}: Setup): Layer.Layer<LocalServices, PlatformError> => {
  const cacheDir = join(dataDir, "repos");
  return Layer.mergeAll(
    Approvals.layer(dataDir),
    Repositories.layer(urlFor ? { cacheDir, urlFor } : { cacheDir }),
    InstalledSkills.layer(places),
    Layer.succeed(DataDir, dataDir)
  ).pipe(Layer.provideMerge(NodeServices.layer));
};

/** Turns the JSON Claude Code sends into the JSON it expects back. */
export const answer = (stdin: string): Promise<string> => {
  const places = defaultPlaces();
  const dataDir = defaultDataDir(places);
  const claude = claudeProcess(runningClaude(process.env["CLAUDE_PID"]));
  const services = Layer.mergeAll(
    Reviewer.layer.pipe(Layer.provide(claude)),
    publisherSources(dataDir)
  ).pipe(Layer.provideMerge(servicesFor({ places, dataDir })));
  return Schema.decodeUnknownEffect(Schema.fromJsonString(HookInput))(stdin).pipe(
    Effect.flatMap(respond),
    Effect.map((output) => JSON.stringify(output)),
    Effect.provide(services),
    Effect.runPromise
  );
};

/** Nobody waits for this, and a check does the same work itself if it fails here. */
export const prepareSources = (): Promise<void> => {
  const dataDir = defaultDataDir(defaultPlaces());
  const services = publisherSources(dataDir).pipe(Layer.provideMerge(NodeServices.layer));
  return prepare(sourcesDir(dataDir)).pipe(
    Effect.provide(services),
    Effect.ignore,
    Effect.runPromise
  );
};
