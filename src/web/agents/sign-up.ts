import { DateTime, Duration, Effect, Schema } from "effect";
import { HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http";
import type { HttpServerError } from "effect/http";
import { visitorOf } from "../visitor-limits.ts";
import { Agents } from "./agents.ts";
import type { AgentProblem } from "./agents.ts";
import { JWT_BEARER, writeGuide } from "./guide.ts";
import { originOf } from "./origin.ts";
import { AGENT_PATHS } from "./paths.ts";

type Answer = HttpServerResponse.HttpServerResponse;
type Request = HttpServerRequest.HttpServerRequest;

/** The only thing that a key allows. */
const SCOPE = "check";
const NOT_STORED = { "cache-control": "no-store" };

const Identity = Schema.Struct({ type: Schema.String });
const Exchange = Schema.Struct({ grant_type: Schema.String, assertion: Schema.String });

const answer = (body: object, status = 200): Answer =>
  HttpServerResponse.jsonUnsafe(body, { status, headers: NOT_STORED });

const refuse = (error: string, description: string, status = 400): Answer =>
  answer({ error, error_description: description }, status);

const NOT_UNDERSTOOD = refuse("invalid_request", `See ${AGENT_PATHS.guide} for how to ask.`);

/** The other ways to register that the protocol knows. */
const OTHER_TYPES: ReadonlyMap<string, string> = new Map([
  ["service_auth", "service_auth_not_enabled"],
  ["identity_assertion", "issuer_not_enabled"],
]);

type Refusal = Readonly<{ error: string; status: number }>;

/** How the protocol names our problems. */
const REFUSALS: Readonly<Record<AgentProblem["reason"], Refusal>> = {
  "no key": { error: "invalid_grant", status: 400 },
  "unknown key": { error: "invalid_grant", status: 400 },
  "too many": { error: "rate_limited", status: 429 },
  unavailable: { error: "temporarily_unavailable", status: 503 },
};

const refuseAgent = ({ reason, message }: AgentProblem): Answer => {
  const { error, status } = REFUSALS[reason];
  return refuse(error, message, status);
};

const notUnderstood = (): Effect.Effect<Answer> => Effect.succeed(NOT_UNDERSTOOD);

/** Every problem has an answer that the protocol knows. */
const orRefuse = <R>(
  asked: Effect.Effect<
    Answer,
    AgentProblem | HttpServerError.HttpServerError | Schema.SchemaError,
    R
  >
): Effect.Effect<Answer, never, R> =>
  asked.pipe(
    Effect.catchTags({
      AgentProblem: (problem) => Effect.succeed(refuseAgent(problem)),
      HttpServerError: notUnderstood,
      SchemaError: notUnderstood,
    })
  );

type Registry = Agents["Service"];

const register = Effect.fnUntraced(function* (agents: Registry, request: Request) {
  const { type } = yield* HttpServerRequest.schemaBodyJson(Identity);
  if (type !== "anonymous") {
    const error = OTHER_TYPES.get(type) ?? "invalid_request";
    return refuse(error, 'Only the type "anonymous" works here.');
  }
  const { id, key, expiresAt } = yield* agents.register(visitorOf(request));
  return answer({
    registration_id: id,
    registration_type: "anonymous",
    identity_assertion: key,
    assertion_expires: DateTime.formatIso(expiresAt),
    pre_claim_scopes: [SCOPE],
  });
}, orRefuse);

/**
 * The access token is the key itself. Every use of it is looked up anyway, so a second secret
 * would protect nothing, and this step only serves clients that expect it.
 */
const exchange = Effect.fnUntraced(function* (agents: Registry) {
  const { grant_type, assertion } = yield* HttpServerRequest.schemaBodyUrlParams(Exchange);
  if (grant_type !== JWT_BEARER) {
    return refuse("unsupported_grant_type", `Only ${JWT_BEARER} works here.`);
  }
  const { expiresAt } = yield* agents.find(assertion);
  const timeLeft = DateTime.distance(yield* DateTime.now, expiresAt);
  return answer({
    access_token: assertion,
    token_type: "Bearer",
    expires_in: Math.floor(Duration.toSeconds(timeLeft)),
    scope: SCOPE,
  });
}, orRefuse);

const describeResource = (origin: string): object => ({
  resource: `${origin}/`,
  resource_name: "skill-issue",
  authorization_servers: [origin],
  scopes_supported: [SCOPE],
  bearer_methods_supported: ["header"],
});

const describeAuthorization = (origin: string): object => ({
  issuer: origin,
  token_endpoint: `${origin}${AGENT_PATHS.token}`,
  grant_types_supported: [JWT_BEARER],
  token_endpoint_auth_methods_supported: ["none"],
  response_types_supported: [],
  scopes_supported: [SCOPE],
  agent_auth: {
    skill: `${origin}${AGENT_PATHS.guide}`,
    identity_endpoint: `${origin}${AGENT_PATHS.register}`,
    identity_types_supported: ["anonymous"],
  },
});

const about =
  (describe: (origin: string) => object) =>
  (request: Request): Effect.Effect<Answer> =>
    Effect.succeed(HttpServerResponse.jsonUnsafe(describe(originOf(request))));

const guide = (request: Request): Effect.Effect<Answer> =>
  Effect.succeed(
    HttpServerResponse.text(writeGuide(originOf(request)), {
      contentType: "text/markdown; charset=utf-8",
    })
  );

/** How an agent gets a key by itself, as https://workos.com/auth-md describes it. */
export const signUpRoutes = HttpRouter.addAll(
  Effect.gen(function* () {
    const agents = yield* Agents;
    return [
      HttpRouter.route("GET", AGENT_PATHS.guide, guide),
      HttpRouter.route("GET", AGENT_PATHS.resource, about(describeResource)),
      HttpRouter.route("GET", AGENT_PATHS.authorization, about(describeAuthorization)),
      HttpRouter.route("POST", AGENT_PATHS.register, (request) => register(agents, request)),
      HttpRouter.route("POST", AGENT_PATHS.token, exchange(agents)),
    ];
  })
);
