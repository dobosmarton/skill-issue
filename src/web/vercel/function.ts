import { Effect, Layer, Option } from "effect";
import { HttpMiddleware, HttpRouter, HttpServer, HttpServerRequest } from "effect/http";
import type { RateLimiter } from "effect/persistence";
import type { Agents } from "../agents/agents.ts";
import { agentRoutes } from "../agents/routes.ts";
import type { Checks } from "../checks.ts";
import { apiRoutes } from "../routes.ts";
import { answerFromAnyCopy } from "./any-copy.ts";

/** Vercel writes this header itself, so a visitor cannot make up another address. */
const VISITOR = "x-forwarded-for";

const findVisitor = HttpMiddleware.make((app) =>
  Effect.updateService(app, HttpServerRequest.HttpServerRequest, (request) =>
    request.modify({ remoteAddress: Option.fromUndefinedOr(request.headers[VISITOR]) })
  )
);

type Services = Checks | Agents | RateLimiter.RateLimiter;

/** What Vercel runs for every question to the API, and for everything that agents ask. */
export type VercelFunction = Readonly<{
  fetch: (request: Request) => Promise<Response>;
  /** Fails when the website cannot start. */
  ready: () => Promise<void>;
}>;

export const vercelFunction = <E>(services: Layer.Layer<Services, E>): VercelFunction => {
  const app = Layer.mergeAll(apiRoutes, agentRoutes).pipe(
    Layer.provide(services),
    Layer.provide(HttpServer.layerServices)
  );
  const { handler, ready } = HttpRouter.toWebHandler(app, {
    // Requests are not logged, because they say what people are looking at.
    disableLogger: true,
    middleware: findVisitor,
  });
  return { fetch: answerFromAnyCopy((request) => handler(request)), ready };
};
