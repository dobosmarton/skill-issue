/** Starts the API of the website on Vercel. Vercel serves the page itself. */
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { Effect, Layer, Option } from "effect";
import type { Config } from "effect";
import { FetchHttpClient } from "effect/http";
import type { HttpClient } from "effect/http";
import { Persistence } from "effect/persistence";
import { aiGateway } from "../ai-gateway.ts";
import { Checks } from "../checks.ts";
import { codeVersion } from "../code-version.ts";
import { engine } from "../engine.ts";
import { limitQuestions } from "../question-limit.ts";
import { ReportMemory } from "../report-memory.ts";
import { publicSettings } from "../settings.ts";
import { memoryLimiter } from "../visitor-limits.ts";
import { vercelFunction } from "./function.ts";
import { gatewayToken } from "./gateway-token.ts";
import { upstash } from "./upstash.ts";

/** The only folder where a function may write. Every running copy has its own. */
const SOURCES_DIR = join(tmpdir(), "skill-issue");
/** The build puts it next to the code, because a copy may not live long enough to download it. */
const TRANCO_FILE = join(import.meta.dirname, "tranco.txt.gz");

const token = gatewayToken();

type Database = Config.Success<typeof publicSettings>["database"];

const chooseStorage = (
  database: Database
): Layer.Layer<Persistence.Persistence, never, HttpClient.HttpClient> =>
  Option.match(database, {
    onSome: (options) => Persistence.layerRedis.pipe(Layer.provide(upstash(options))),
    onNone: () =>
      Persistence.layerMemory.pipe(
        Layer.tap(() =>
          Effect.logWarning("No database, so every running copy remembers reports for itself")
        )
      ),
  });

const services = Effect.gen(function* () {
  const { model, questionsPerDay, githubToken, database } = yield* publicSettings;
  const memory = ReportMemory.layer({
    version: `${yield* codeVersion} ${model}`,
    storage: chooseStorage(database),
  });
  return Checks.layer.pipe(
    Layer.provide(memory),
    Layer.provide(engine({ githubToken, dir: SOURCES_DIR, trancoFile: TRANCO_FILE })),
    Layer.provide(limitQuestions(questionsPerDay)),
    Layer.provide(aiGateway({ key: token.newest, model })),
    Layer.provideMerge(memoryLimiter),
    Layer.provide(FetchHttpClient.layer)
  );
}).pipe(Layer.unwrap, Layer.provide(NodeServices.layer));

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
