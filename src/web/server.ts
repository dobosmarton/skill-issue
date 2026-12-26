import { createServer } from "node:http";
import * as NodeHttpServer from "@effect/platform-node/NodeHttpServer";
import type * as NodeServices from "@effect/platform-node/NodeServices";
import { Effect, Layer } from "effect";
import type { PlatformError } from "effect/PlatformError";
import { HttpRouter, HttpServerResponse, HttpStaticServer } from "effect/http";
import type { HttpServer } from "effect/http";
import type { ServeError } from "effect/http/HttpServerError";
import { HttpApiBuilder } from "effect/http-api";
import { RateLimiter } from "effect/persistence";
import { Api } from "./api.ts";
import { Checks } from "./checks.ts";
import { findVisitor, takeTurn } from "./visitor-limits.ts";

export type Address = Readonly<{ host: string; port: number }>;

/** The page loads nothing from other sites, and other sites cannot show it in a frame. */
const SECURITY_HEADERS = {
  "Content-Security-Policy": [
    "default-src 'none'",
    ...["script-src", "style-src", "font-src", "img-src", "connect-src", "form-action"].map(
      (kind) => `${kind} 'self'`
    ),
    "base-uri 'none'",
    "frame-ancestors 'none'",
  ].join("; "),
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "Cross-Origin-Opener-Policy": "same-origin",
  "Strict-Transport-Security": "max-age=31536000",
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
        takeTurn(limiter, "find", request).pipe(
          Effect.andThen(checks.find(query.link)),
          Effect.tapDefect(Effect.logError)
        ),
      check: ({ query, request }) =>
        takeTurn(limiter, "check", request).pipe(
          Effect.andThen(checks.check(query)),
          Effect.tapDefect(Effect.logError)
        ),
    });
  })
);

const securityHeaders = HttpRouter.middleware(
  (app) => Effect.map(app, HttpServerResponse.setHeaders(SECURITY_HEADERS)),
  { global: true }
);

/** The API and the page. `pageDir` holds the built page. */
export const website = (
  { host, port }: Address,
  pageDir: string
): Layer.Layer<
  HttpServer.HttpServer | NodeServices.NodeServices,
  ServeError | PlatformError,
  Checks | RateLimiter.RateLimiter
> => {
  const routes = Layer.mergeAll(
    HttpApiBuilder.layer(Api).pipe(Layer.provide(apiHandlers)),
    HttpStaticServer.layer({ root: pageDir, cacheControl: "no-cache" }),
    securityHeaders
  );
  // Requests are not logged, because they say what people are looking at.
  return HttpRouter.serve(routes, { disableLogger: true, middleware: findVisitor }).pipe(
    Layer.provideMerge(NodeHttpServer.layer(createServer, { host, port }))
  );
};
