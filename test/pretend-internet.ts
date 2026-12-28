import { Effect, Layer } from "effect";
import { HttpClient, HttpClientError, HttpClientResponse } from "effect/http";
import type { HttpClientRequest } from "effect/http";

export type Respond = (request: HttpClientRequest.HttpClientRequest, url: URL) => Response | Error;

/** Answers every request without the internet. An error means that no connection was possible. */
export const pretendInternet = (respond: Respond): Layer.Layer<HttpClient.HttpClient> =>
  Layer.succeed(
    HttpClient.HttpClient,
    HttpClient.make((request, url) => {
      const answer = respond(request, url);
      return answer instanceof Error
        ? Effect.fail(
            new HttpClientError.HttpClientError({
              reason: new HttpClientError.TransportError({ request, cause: answer }),
            })
          )
        : Effect.succeed(HttpClientResponse.fromWeb(request, answer));
    })
  );

/** What a request sends, as text. */
export const bodyOf = ({ body }: HttpClientRequest.HttpClientRequest): string =>
  body._tag === "Uint8Array" ? new TextDecoder().decode(body.body) : "";

/** An error the way Node reports one. */
export const failure = (code: string): Error => Object.assign(new Error(code), { code });
