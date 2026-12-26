import { join } from "node:path";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { Effect, Layer, Schema } from "effect";
import { FetchHttpClient } from "effect/http";
import type { PlatformError } from "effect/PlatformError";
import { Accounts } from "../core/accounts.ts";
import { Approvals } from "../core/approvals.ts";
import { Registry } from "../core/registry.ts";
import { Repositories } from "../core/repositories.ts";
import type { RepositoryOptions } from "../core/repositories.ts";
import { claudeReviewer } from "./claude-reviewer.ts";
import { HookInput } from "./hook-messages.ts";
import { InstalledSkills } from "./installed-skills.ts";
import { defaultPlaces } from "./places.ts";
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

/** Everything except the publisher list, GitHub accounts and the reviewer, which tests replace. */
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
  const ownDataDir = join(places.configDir, "plugins", "data", "skill-issue");
  const dataDir = process.env["CLAUDE_PLUGIN_DATA"] ?? ownDataDir;
  const reviewer = claudeReviewer(runningClaude(process.env["CLAUDE_PID"]));
  const services = Layer.mergeAll(
    servicesFor({ places, dataDir }),
    Registry.layer,
    Accounts.layer().pipe(Layer.provide(FetchHttpClient.layer)),
    reviewer.pipe(Layer.provide(NodeServices.layer))
  );
  return Schema.decodeUnknownEffect(Schema.fromJsonString(HookInput))(stdin).pipe(
    Effect.flatMap(respond),
    Effect.map((output) => JSON.stringify(output)),
    Effect.provide(services),
    Effect.runPromise
  );
};
