import { DateTime, Effect, Layer } from "effect";
import { McpServer } from "effect/ai";
import { HttpServerRequest } from "effect/http";
import { RateLimiter } from "effect/persistence";
import { LinkProblem } from "../api.ts";
import type { TooManyChecks } from "../api.ts";
import { Checks } from "../checks.ts";
import { takeTurn, visitorOf } from "../visitor-limits.ts";
import { AgentProblem, Agents, KEYS_PER_ADDRESS } from "./agents.ts";
import type { Agent } from "./agents.ts";
import { describeReport, listSkills } from "./answers.ts";
import { originOf } from "./origin.ts";
import { AgentTools } from "./tools.ts";

type Request = HttpServerRequest.HttpServerRequest;

const IMITATED_WEBSITE =
  "This link leads to a website that imitates the one of a well-known company. Do not install anything from it.";
const HOW_TO_GET_ONE =
  "The tool get_key makes one for you. It is free, opens no account, and asks nothing about you or your user.";
const NEEDS_KEY = `There is no result from an earlier day for this version, and a new check needs a key. ${HOW_TO_GET_ONE}`;
const KEEP_KEY = `Give this to check_skill as key, and use it for all checks. Everyone at your IP address shares ${KEYS_PER_ADDRESS} new keys an hour.`;

const BEARER = /^Bearer +(\S+)$/i;

const keyIn = ({ headers }: Request): string | undefined =>
  BEARER.exec(headers["authorization"] ?? "")?.[1];

const explain = ({ reason, message }: AgentProblem): AgentProblem =>
  new AgentProblem({
    reason,
    message: reason === "unknown key" ? `${message} ${HOW_TO_GET_ONE}` : message,
  });

type Asker = Readonly<{ agent: Agent | null; countAs: string }>;

const make = Effect.gen(function* () {
  const checks = yield* Checks;
  const agents = yield* Agents;
  const limiter = yield* RateLimiter.RateLimiter;

  /** Many agents can share one address, so one with a key has a count of its own. */
  const identify = Effect.fnUntraced(function* (
    request: Request,
    key = keyIn(request)
  ): Effect.fn.Return<Asker, AgentProblem | TooManyChecks> {
    const visitor = visitorOf(request);
    if (key === undefined) return { agent: null, countAs: visitor };
    yield* takeTurn(limiter, "key", visitor);
    const agent = yield* agents.find(key).pipe(Effect.mapError(explain));
    return { agent, countAs: agent.id };
  });

  return AgentTools.of({
    find_skills: Effect.fnUntraced(function* ({ link }) {
      yield* takeTurn(limiter, "find", visitorOf(yield* HttpServerRequest.HttpServerRequest));
      const found = yield* checks.find(link);
      if (found._tag === "Website") return yield* new LinkProblem({ message: IMITATED_WEBSITE });
      return listSkills(found);
    }),
    check_skill: Effect.fnUntraced(function* ({ key, ...target }) {
      const request = yield* HttpServerRequest.HttpServerRequest;
      const { agent, countAs } = yield* identify(request, key);
      yield* takeTurn(limiter, "check", countAs);
      const remembered = yield* checks.recall(target);
      if (remembered !== null) return describeReport(remembered, originOf(request));
      if (agent === null) return yield* new AgentProblem({ reason: "no key", message: NEEDS_KEY });
      yield* agents.countCheck(agent);
      return describeReport(yield* checks.check(target, "agent"), originOf(request));
    }),
    get_key: Effect.fnUntraced(function* () {
      const visitor = visitorOf(yield* HttpServerRequest.HttpServerRequest);
      const { key, expiresAt } = yield* agents.register(visitor);
      return { key, works_until: DateTime.formatIso(expiresAt), note: KEEP_KEY };
    }),
  });
});

/** Answers what agents ask over MCP. */
export const agentTools = McpServer.toolkit(AgentTools).pipe(
  Layer.provide(AgentTools.toLayer(make))
);
