import { Context, Effect, Layer, Schedule, Schema } from "effect";
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http";
import type { Persistence } from "effect/persistence";
import { ownerOf } from "../registry.ts";
import { toSlug } from "../source.ts";
import { remembered } from "./remembered.ts";
import { unansweredBy } from "./unanswered.ts";
import type { Unanswered } from "./unanswered.ts";

/**
 * To publish as "com.notion/mcp", a company has to prove that it owns notion.com. The entry also
 * names a repository, and with that a GitHub account.
 */
const Entry = Schema.Struct({ name: Schema.String, account: Schema.String });
export type Entry = typeof Entry.Type;

const SOURCE = "MCP Registry";
const ADDRESS = "https://registry.modelcontextprotocol.io/v0/servers";
const TIMEOUT = "5 seconds";
const RETRY_AFTER = "300 millis";
const MAX_ENTRIES = 100;
/** Proven by signing in to GitHub, not through a website. */
const GITHUB_NAME = /^io\.github\./i;

const Answer = Schema.Struct({
  servers: Schema.NullOr(
    Schema.Array(
      Schema.Struct({
        server: Schema.Struct({
          name: Schema.String,
          repository: Schema.optionalKey(
            Schema.NullOr(Schema.Struct({ url: Schema.optionalKey(Schema.String) }))
          ),
        }),
      })
    )
  ),
});

const toEntries = ({ servers }: typeof Answer.Type): readonly Entry[] =>
  (servers ?? []).flatMap(({ server: { name, repository } }) => {
    const repo = toSlug(repository?.url ?? "");
    return repo === null || GITHUB_NAME.test(name) ? [] : [{ name, account: ownerOf(repo) }];
  });

const search = (
  client: HttpClient.HttpClient,
  name: string
): Effect.Effect<readonly Entry[], Unanswered> =>
  client
    .get(ADDRESS, { urlParams: { search: name, limit: MAX_ENTRIES } })
    .pipe(
      Effect.flatMap(HttpClientResponse.schemaBodyJson(Answer)),
      Effect.map(toEntries),
      Effect.timeout(TIMEOUT),
      Effect.mapError(unansweredBy(SOURCE))
    );

const make = Effect.gen(function* () {
  const client = (yield* HttpClient.HttpClient).pipe(
    HttpClient.mapRequest(HttpClientRequest.acceptJson),
    HttpClient.filterStatusOk,
    HttpClient.retryTransient({ times: 1, schedule: Schedule.spaced(RETRY_AFTER) })
  );
  const find = yield* remembered(SOURCE, Schema.Array(Entry), (name) => search(client, name));
  return { find };
});

/** The public list of MCP servers. */
export class McpRegistry extends Context.Service<
  McpRegistry,
  { readonly find: (name: string) => Effect.Effect<readonly Entry[], Unanswered> }
>()("skill-issue/core/proof/McpRegistry") {
  static readonly layer: Layer.Layer<
    McpRegistry,
    never,
    HttpClient.HttpClient | Persistence.Persistence
  > = Layer.effect(McpRegistry, make);
}
