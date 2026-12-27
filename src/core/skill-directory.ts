import { Context, Effect, Layer, Schedule, Schema } from "effect";
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http";
import type { Persistence } from "effect/persistence";
import { remembered } from "./proof/remembered.ts";
import { unansweredBy } from "./proof/unanswered.ts";
import type { Unanswered } from "./proof/unanswered.ts";
import { isSlug } from "./source.ts";

const Listing = Schema.Struct({
  repo: Schema.String,
  name: Schema.String,
  installs: Schema.Finite,
});
/** A skill that is listed in the directory. */
export type Listing = typeof Listing.Type;

const SOURCE = "skills.sh";
const ADDRESS = "https://skills.sh/api/search";
const TIMEOUT = "5 seconds";
const RETRY_AFTER = "300 millis";
/** The search also finds names that are only similar. */
const MAX_RESULTS = 20;

const Answer = Schema.Struct({
  skills: Schema.Array(
    Schema.Struct({ source: Schema.String, name: Schema.String, installs: Schema.Finite })
  ),
});

const search = (
  client: HttpClient.HttpClient,
  name: string
): Effect.Effect<readonly Listing[], Unanswered> =>
  client.get(ADDRESS, { urlParams: { q: name, limit: MAX_RESULTS } }).pipe(
    Effect.flatMap(HttpClientResponse.schemaBodyJson(Answer)),
    Effect.map(({ skills }) =>
      skills
        .filter((skill) => isSlug(skill.source) && skill.name.toLowerCase() === name)
        .map((skill) => ({ repo: skill.source, name: skill.name, installs: skill.installs }))
        .toSorted((a, b) => b.installs - a.installs)
    ),
    Effect.timeout(TIMEOUT),
    Effect.mapError(unansweredBy(SOURCE))
  );

const make = Effect.gen(function* () {
  const client = (yield* HttpClient.HttpClient).pipe(
    HttpClient.mapRequest(HttpClientRequest.acceptJson),
    HttpClient.filterStatusOk,
    HttpClient.retryTransient({ times: 1, schedule: Schedule.spaced(RETRY_AFTER) })
  );
  const find = yield* remembered(SOURCE, Schema.Array(Listing), (name) => search(client, name));
  return SkillDirectory.of({ find: (name) => find(name.toLowerCase()) });
});

/**
 * The public directory at skills.sh. Anyone can be listed there, so a result is only a place to
 * look at, and never says who published something.
 */
export class SkillDirectory extends Context.Service<
  SkillDirectory,
  {
    /** The skills with exactly this name, the most installed first. */
    readonly find: (name: string) => Effect.Effect<readonly Listing[], Unanswered>;
  }
>()("skill-issue/core/SkillDirectory") {
  static readonly layer: Layer.Layer<
    SkillDirectory,
    never,
    HttpClient.HttpClient | Persistence.Persistence
  > = Layer.effect(SkillDirectory, make);
}
