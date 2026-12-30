import assert from "node:assert/strict";
import { Schema } from "effect";
import { it } from "vitest";
import { KEYS_PER_ADDRESS } from "../src/web/agents/agents.ts";
import type { VercelFunction } from "../src/web/vercel/function.ts";
import {
  getKey,
  post,
  readJson,
  register,
  Registration,
  VISITOR,
  WEBSITE,
} from "./agent-fixture.ts";
import { createWorld } from "./fixture.ts";
import { startFunction } from "./website-fixture.ts";

const JWT_BEARER = "urn:ietf:params:oauth:grant-type:jwt-bearer";

const Refusal = Schema.Struct({ error: Schema.String, error_description: Schema.NonEmptyString });
const Token = Schema.Struct({
  access_token: Schema.String,
  token_type: Schema.String,
  expires_in: Schema.Int,
  scope: Schema.String,
});
const Resource = Schema.Struct({ authorization_servers: Schema.Array(Schema.String) });
const Authorization = Schema.Struct({
  token_endpoint: Schema.String,
  agent_auth: Schema.Struct({
    skill: Schema.String,
    identity_endpoint: Schema.String,
    identity_types_supported: Schema.Array(Schema.String),
  }),
});

const start = (): VercelFunction => startFunction(createWorld());

const read = ({ fetch }: VercelFunction, path: string): Promise<Response> =>
  fetch(new Request(`${WEBSITE}${path}`, { headers: VISITOR }));

const exchange = (
  website: VercelFunction,
  assertion: string,
  grant_type = JWT_BEARER
): Promise<Response> =>
  post(website, "/oauth2/token", new URLSearchParams({ grant_type, assertion }));

const errorOf = async (response: Response): Promise<string> =>
  `${response.status} ${(await readJson(Refusal, response)).error}`;

it("sign-up: an agent gets a key without an account, and it is not stored on the way", async () => {
  const response = await register(start());
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "no-store");
  const registration = await readJson(Registration, response);
  assert.equal(registration.registration_type, "anonymous");
  assert.match(registration.registration_id, /^[0-9a-f]{64}$/);
  assert.match(registration.identity_assertion, /^skill_issue_[\w-]{43}$/);
  assert.ok(Date.parse(registration.assertion_expires) > Date.now());
});

it("sign-up: a key can be exchanged for an access token that lasts as long", async () => {
  const website = start();
  const key = await getKey(website);
  const { expires_in, ...token } = await readJson(Token, await exchange(website, key));
  assert.deepEqual(token, { access_token: key, token_type: "Bearer", scope: "check" });
  const days = expires_in / (24 * 60 * 60);
  assert.ok(days > 89.9 && days <= 90);
});

it.each([
  { problem: "no type", body: {}, error: "400 invalid_request" },
  { problem: "no JSON", body: "type=anonymous", error: "400 invalid_request" },
  { problem: "an unknown type", body: { type: "human" }, error: "400 invalid_request" },
  { problem: "a word of JavaScript", body: { type: "constructor" }, error: "400 invalid_request" },
  {
    problem: "an e-mail address",
    body: { type: "service_auth" },
    error: "400 service_auth_not_enabled",
  },
  {
    problem: "another service's word",
    body: { type: "identity_assertion" },
    error: "400 issuer_not_enabled",
  },
])("sign-up: $problem gets no key", async ({ body, error }) => {
  assert.equal(await errorOf(await post(start(), "/agent/identity", body)), error);
});

it("sign-up: an agent that asks for too many keys hears that it should wait", async () => {
  const website = start();
  await Promise.all(Array.from({ length: KEYS_PER_ADDRESS }, () => register(website)));
  assert.equal(await errorOf(await register(website)), "429 rate_limited");
});

it("sign-up: only a known key can be exchanged, and only in one way", async () => {
  const website = start();
  assert.equal(await errorOf(await exchange(website, "wrong")), "400 invalid_grant");
  const otherWay = await exchange(website, "wrong", "password");
  assert.equal(await errorOf(otherWay), "400 unsupported_grant_type");
  const empty = await post(website, "/oauth2/token", new URLSearchParams());
  assert.equal(await errorOf(empty), "400 invalid_request");
});

it("sign-up: an agent finds the way from the address of the website", async () => {
  const website = start();
  const resource = await read(website, "/.well-known/oauth-protected-resource");
  assert.deepEqual((await readJson(Resource, resource)).authorization_servers, [WEBSITE]);
  const server = await read(website, "/.well-known/oauth-authorization-server");
  assert.deepEqual(await readJson(Authorization, server), {
    token_endpoint: `${WEBSITE}/oauth2/token`,
    agent_auth: {
      skill: `${WEBSITE}/auth.md`,
      identity_endpoint: `${WEBSITE}/agent/identity`,
      identity_types_supported: ["anonymous"],
    },
  });
  const guide = await read(website, "/auth.md");
  assert.match(guide.headers.get("content-type") ?? "", /^text\/markdown/);
  assert.ok((await guide.text()).includes(`POST ${WEBSITE}/agent/identity`));
});
