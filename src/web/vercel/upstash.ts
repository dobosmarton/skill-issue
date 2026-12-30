import { Effect, Layer, Schema } from "effect";
import type { Redacted, Scope } from "effect";
import { HttpBody, HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http";
import { Redis } from "effect/persistence";

type Options = Readonly<{ url: string; token: Redacted.Redacted }>;

/** What comes back depends on the command, so only the one who sends it knows its type. */
const Answer = Schema.Union([
  Schema.Struct({ result: Schema.Any }),
  Schema.Struct({ error: Schema.String }),
]);

const toRedisError = (cause: unknown): Redis.RedisError => new Redis.RedisError({ cause });

const noConnection = Effect.fail(toRedisError("There is no lasting connection over HTTPS"));

const make = Effect.fnUntraced(function* ({
  url,
  token,
}: Options): Effect.fn.Return<Redis.Redis["Service"], never, HttpClient.HttpClient | Scope.Scope> {
  const client = (yield* HttpClient.HttpClient).pipe(
    HttpClient.mapRequest(HttpClientRequest.bearerToken(token))
  );
  const send: Redis.Redis["Service"]["send"] = (...command) =>
    client.post(url, { body: HttpBody.jsonUnsafe(command) }).pipe(
      Effect.flatMap(HttpClientResponse.schemaBodyJson(Answer)),
      Effect.mapError(toRedisError),
      // Effect has to see this text: it sends a script again that the database forgot.
      Effect.flatMap((answer) =>
        "error" in answer ? Effect.fail(toRedisError(answer.error)) : Effect.succeed(answer.result)
      )
    );
  return yield* Redis.make({ send, connect: noConnection, subscribe: () => noConnection });
});

/**
 * A Redis database at Upstash, asked over HTTPS. Vercel can stop a function at any moment, so a
 * lasting connection would only break.
 */
export const upstash = (options: Options): Layer.Layer<Redis.Redis, never, HttpClient.HttpClient> =>
  Layer.effect(Redis.Redis, make(options));
