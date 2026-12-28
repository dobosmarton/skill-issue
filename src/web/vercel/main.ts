/** Starts the API of the website on Vercel. Vercel serves the page itself. */
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { Effect, Layer, Redacted } from "effect";
import { Checks } from "../checks.ts";
import { claudeApi } from "../claude-api.ts";
import { engine } from "../engine.ts";
import { publicSettings } from "../settings.ts";
import { memoryLimiter } from "../visitor-limits.ts";
import { vercelFunction } from "./function.ts";

/** The only folder where a function may write. Every running copy has its own. */
const SOURCES_DIR = join(tmpdir(), "skill-issue");
/** The build puts it next to the code, because a copy may not live long enough to download it. */
const TRANCO_FILE = join(import.meta.dirname, "tranco.txt.gz");

const services = Effect.gen(function* () {
  const { claudeKey, questionsPerDay, githubToken } = yield* publicSettings;
  const claude = claudeApi({ apiKey: Redacted.value(claudeKey), questionsPerDay });
  return Checks.layer.pipe(
    Layer.provide(engine({ githubToken, dir: SOURCES_DIR, trancoFile: TRANCO_FILE })),
    Layer.provide(claude),
    Layer.provideMerge(memoryLimiter),
    Layer.provide(NodeServices.layer)
  );
}).pipe(Layer.unwrap);

const { fetch, ready } = vercelFunction(services);
// Without its keys, the website does not start.
await ready();

/** Vercel looks for a default export with this function. */
export default { fetch };
