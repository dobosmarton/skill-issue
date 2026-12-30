import { createServer } from "node:http";
import * as NodeHttpServer from "@effect/platform-node/NodeHttpServer";
import type * as NodeServices from "@effect/platform-node/NodeServices";
import { Effect, Layer } from "effect";
import type { Cause } from "effect";
import type { PlatformError } from "effect/PlatformError";
import { HttpRouter, HttpServerResponse, HttpStaticServer } from "effect/http";
import type { HttpServer } from "effect/http";
import type { ServeError } from "effect/http/HttpServerError";
import type { RateLimiter } from "effect/persistence";
import type { Agents } from "./agents/agents.ts";
import { agentRoutes } from "./agents/routes.ts";
import type { Checks } from "./checks.ts";
import { apiRoutes } from "./routes.ts";
import { SECURITY_HEADERS } from "./security-headers.ts";

/** Other computers cannot reach it, because it may use the Claude Code of whoever starts it. */
const THIS_COMPUTER = "127.0.0.1";

const securityHeaders = HttpRouter.middleware(
  (app) => Effect.map(app, HttpServerResponse.setHeaders(SECURITY_HEADERS)),
  { global: true }
);

/** The website on your own computer. `pageDir` holds the built page. */
export const website = (
  port: number,
  pageDir: string
): Layer.Layer<
  HttpServer.HttpServer | NodeServices.NodeServices,
  ServeError | PlatformError | Cause.IllegalArgumentError,
  Checks | Agents | RateLimiter.RateLimiter
> => {
  const routes = Layer.mergeAll(
    apiRoutes,
    agentRoutes,
    HttpStaticServer.layer({ root: pageDir, cacheControl: "no-cache" }),
    securityHeaders
  );
  // Requests are not logged, because they say what people are looking at.
  return HttpRouter.serve(routes, { disableLogger: true }).pipe(
    Layer.provideMerge(NodeHttpServer.layer(createServer, { host: THIS_COMPUTER, port }))
  );
};
