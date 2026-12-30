import { Option, Schema } from "effect";
import { McpProtocol } from "effect/ai";
import { AGENT_PATHS } from "../agents/paths.ts";

type Ask = (request: Request) => Promise<Response>;

const VERSION = "mcp-protocol-version";
const SESSION = "mcp-session-id";
const SESSIONLESS = McpProtocol.v2026_07_28.protocolVersion;
/** For an app that does not say which version it speaks. */
const OLDEST = McpProtocol.v2025_06_18.protocolVersion;

const GREETING = "initialize";
const readGreeting = Schema.decodeUnknownOption(
  Schema.fromJsonString(Schema.Struct({ method: Schema.Literal(GREETING) }))
);
const isGreeting = (message: string): boolean => Option.isSome(readGreeting(message));

/** Makes the copy that gets it open a session. */
const greet = (url: string, protocolVersion: string): Request =>
  new Request(url, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 0,
      method: GREETING,
      params: { protocolVersion, capabilities: {}, clientInfo: { name: "any-copy", version: "1" } },
    }),
  });

const usesSessions = ({ method, url, headers }: Request): boolean =>
  method === "POST" &&
  new URL(url).pathname === AGENT_PATHS.mcp &&
  headers.get(VERSION) !== SESSIONLESS;

/** Also replaces the number of a session that another copy knew. */
const withNewSession = async (ask: Ask, request: Request): Promise<Request> => {
  const greeted = await ask(greet(request.url, request.headers.get(VERSION) ?? OLDEST));
  await greeted.body?.cancel();
  const headers = new Headers(request.headers);
  headers.set(SESSION, greeted.headers.get(SESSION) ?? "");
  return new Request(request, { headers });
};

const hideSession = ({ body, status, headers }: Response): Response => {
  const shown = new Headers(headers);
  shown.delete(SESSION);
  return new Response(body, { status, headers: shown });
};

/**
 * Lets any running copy of the website answer an app. The older versions of MCP open a session,
 * which only one copy knows, and most apps give up when another one answers. They also work without
 * a session. So none of them hears of one, and each of their questions gets its own.
 */
export const answerFromAnyCopy =
  (ask: Ask): Ask =>
  async (request) => {
    if (!usesSessions(request)) return ask(request);
    const message = await request.clone().text();
    return hideSession(
      await ask(isGreeting(message) ? request : await withNewSession(ask, request))
    );
  };
