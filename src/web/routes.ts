import { Duration, Effect, Layer } from "effect";
import { HttpEffect, HttpServerResponse } from "effect/http";
import type { HttpServerRequest } from "effect/http";
import { HttpApiBuilder } from "effect/http-api";
import { RateLimiter } from "effect/persistence";
import { Api } from "./api.ts";
import { Checks, rememberReport } from "./checks.ts";
import { takeTurn, visitorOf } from "./visitor-limits.ts";

/** Only Vercel's network reads this header, and it takes it out of the answer. */
const SHARED_CACHE = "Vercel-CDN-Cache-Control";

/** It only changes once a day. */
const SHARE_LIST = "10 minutes";

/** Lets Vercel give the same answer to everyone else who asks this. */
const shareFor = (
  time: Duration.Input
): Effect.Effect<void, never, HttpServerRequest.HttpServerRequest> => {
  const seconds = Duration.toSeconds(time);
  return HttpEffect.appendPreResponseHandler((_request, response) =>
    Effect.succeed(HttpServerResponse.setHeader(response, SHARED_CACHE, `max-age=${seconds}`))
  );
};

export const apiHandlers = HttpApiBuilder.group(
  Api,
  "checks",
  Effect.fnUntraced(function* (handlers) {
    const checks = yield* Checks;
    const limiter = yield* RateLimiter.RateLimiter;
    return handlers.handleAll({
      health: () => Effect.void,
      find: ({ query, request }) =>
        takeTurn(limiter, "find", visitorOf(request)).pipe(
          Effect.andThen(checks.find(query.link)),
          Effect.tapDefect(Effect.logError)
        ),
      check: ({ query, request }) =>
        takeTurn(limiter, "check", visitorOf(request)).pipe(
          Effect.andThen(checks.check(query, "visitor")),
          Effect.tap((report) => shareFor(rememberReport(report))),
          Effect.tapDefect(Effect.logError)
        ),
      earlier: () =>
        checks.earlier.pipe(Effect.tap(shareFor(SHARE_LIST)), Effect.tapDefect(Effect.logError)),
    });
  })
);

export const apiRoutes = HttpApiBuilder.layer(Api).pipe(Layer.provide(apiHandlers));
