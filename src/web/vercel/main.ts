/** Starts the API of the website on Vercel. Vercel serves the page itself. */
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { Effect, Layer } from "effect";
import { FetchHttpClient } from "effect/http";
import { aiGateway } from "../ai-gateway.ts";
import { Checks } from "../checks.ts";
import { engine } from "../engine.ts";
import { limitQuestions } from "../question-limit.ts";
import { publicSettings } from "../settings.ts";
import { memoryLimiter } from "../visitor-limits.ts";
import { vercelFunction } from "./function.ts";
import { gatewayToken } from "./gateway-token.ts";

/** The only folder where a function may write. Every running copy has its own. */
const SOURCES_DIR = join(tmpdir(), "skill-issue");
/** The build puts it next to the code, because a copy may not live long enough to download it. */
const TRANCO_FILE = join(import.meta.dirname, "tranco.txt.gz");

const token = gatewayToken();

const services = Effect.gen(function* () {
  const { model, questionsPerDay, githubToken } = yield* publicSettings;
  return Checks.layer.pipe(
    Layer.provide(engine({ githubToken, dir: SOURCES_DIR, trancoFile: TRANCO_FILE })),
    Layer.provide(limitQuestions(questionsPerDay)),
    Layer.provide(aiGateway({ key: token.newest, model })),
    Layer.provideMerge(memoryLimiter),
    Layer.provide(FetchHttpClient.layer),
    Layer.provide(NodeServices.layer)
  );
}).pipe(Layer.unwrap);

const { fetch, ready } = vercelFunction(services);
// Without its settings, the website does not start.
await ready();

/** Vercel looks for a default export with this function. */
export default {
  fetch: (request: Request): Promise<Response> => {
    token.takeFrom(request);
    return fetch(request);
  },
};
