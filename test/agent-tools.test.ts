import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { Effect, Layer, Schema } from "effect";
import type { Scope } from "effect";
import { McpClient, McpProtocol } from "effect/ai";
import type { McpSchema } from "effect/ai";
import { FetchHttpClient } from "effect/http";
import { TestClock } from "effect/testing";
import { KEYS_PER_ADDRESS } from "../src/web/agents/agents.ts";
import { CheckResult, SkillList } from "../src/web/agents/answers.ts";
import type { Target } from "../src/web/api.ts";
import { targetOf } from "../src/web/page/place.ts";
import type { VercelFunction } from "../src/web/vercel/function.ts";
import { getKey, VISITOR, WEBSITE } from "./agent-fixture.ts";
import { createWorld, HARMLESS, inFolder, skill } from "./fixture.ts";
import { lastingStorage } from "./storage-fixture.ts";
import { openWebsite, startFunction } from "./website-fixture.ts";

const DAY = 24 * 60 * 60 * 1000;

type Headers = Readonly<Record<string, string>>;
type Protocol = Parameters<typeof McpClient.layerHttp>[0]["protocol"];
type Result = McpSchema.CallToolResult;
type Call = (name: string, args: object) => Effect.Effect<Result, Error>;

type Website = Pick<VercelFunction, "fetch">;

/** Connects a real MCP client to the function, without a network. */
const connect = Effect.fnUntraced(function* (
  { fetch }: Website,
  headers: Headers = {},
  protocol: Protocol = McpProtocol.v2026_07_28
): Effect.fn.Return<Call, Error, Scope.Scope> {
  const client = yield* Layer.build(
    McpClient.layerHttp({
      name: "test",
      version: "1",
      url: `${WEBSITE}/mcp`,
      protocol,
      headers: { ...VISITOR, ...headers },
    }).pipe(
      Layer.provide(FetchHttpClient.layer),
      Layer.provide(
        Layer.succeed(FetchHttpClient.Fetch, (input, init) => fetch(new Request(input, init)))
      )
    )
  ).pipe(Effect.flatMap((context) => McpClient.McpClient.pipe(Effect.provideContext(context))));
  const tools = yield* client.listTools();
  return (name, args) => {
    const tool = tools.find((one) => one.name === name) ?? assert.fail(`there is no ${name}`);
    return client.callTool({ tool, arguments: { ...args } });
  };
});

const connectWithKey = Effect.fnUntraced(function* (
  website: VercelFunction,
  protocol?: Protocol
): Effect.fn.Return<Call, Error, Scope.Scope> {
  const key = yield* Effect.promise(() => getKey(website));
  return yield* connect(website, { authorization: `Bearer ${key}` }, protocol);
});

const textOf = ({ content: [first] }: Result): string =>
  first?.type === "text" ? first.text : assert.fail("the answer is no text");

const read = <S extends Schema.ConstraintDecoder<unknown>>(schema: S, result: Result): S["Type"] =>
  Schema.decodeUnknownSync(Schema.fromJsonString(schema))(textOf(result));

/** The message of an answer that has to be a refusal. */
const refusalOf = (result: Result): string => {
  assert.equal(result.isError, true);
  return textOf(result);
};

const publishNotes = (
  ...[answers]: Parameters<typeof createWorld>
): ReturnType<typeof createWorld> => {
  const world = createWorld(answers);
  world.publish("someone/skills", inFolder("skills/notes", { "SKILL.md": skill("notes") }));
  return world;
};

const findNotes = Effect.fnUntraced(function* (call: Call): Effect.fn.Return<Target, Error> {
  const found = yield* call("find_skills", { link: "someone/skills" });
  const { repo, commit, skills } = read(SkillList, found);
  const [{ folder, kind } = assert.fail("nothing was found")] = skills;
  return { repo, commit, folder, kind };
});

const VERSIONS = [
  { version: "2026-07-28", protocol: McpProtocol.v2026_07_28 },
  { version: "2025-11-25", protocol: McpProtocol.v2025_11_25 },
  { version: "2025-06-18", protocol: McpProtocol.v2025_06_18 },
];

it.live.each(VERSIONS)(
  "mcp $version: an agent finds a skill and checks exactly that version",
  ({ protocol }) =>
    Effect.gen(function* () {
      const call = yield* connectWithKey(startFunction(publishNotes()), protocol);
      const target = yield* findNotes(call);
      const result = yield* call("check_skill", target);
      const answer = read(CheckResult, result);
      assert.deepEqual(result.structuredContent, answer);
      assert.equal(answer.colour, "green");
      assert.deepEqual(answer.checked, target);
      assert.deepEqual(answer.reasons, []);
      assert.match(
        answer.install_from,
        /^https:\/\/github\.com\/someone\/skills\/tree\/[0-9a-f]{40}\/skills\/notes$/
      );
      assert.ok(answer.report.startsWith(`${WEBSITE}/?repo=someone%2Fskills&commit=`));
    })
);

it.live.each(VERSIONS)("mcp $version: any running copy of the website can answer", ({ protocol }) =>
  Effect.gen(function* () {
    const world = publishNotes();
    const copies = [startFunction(world), startFunction(world), startFunction(world)];
    // Every question goes to another copy, as it can on Vercel.
    const fetch: Website["fetch"] = (request) => {
      const next = copies.shift() ?? assert.fail("there is no copy");
      copies.push(next);
      return next.fetch(request);
    };
    const call = yield* connect({ fetch }, {}, protocol);
    assert.deepEqual(yield* findNotes(call), yield* findNotes(call));
  })
);

it.live("mcp: without a key, an agent learns how to get one, and can then use it", () =>
  Effect.gen(function* () {
    const reviews: string[] = [];
    const review = ({ name }: { name: string }): typeof HARMLESS => {
      reviews.push(name);
      return HARMLESS;
    };
    const website = startFunction(publishNotes({ review }));
    const call = yield* connect(website);
    const target = yield* findNotes(call);
    const refusal = refusalOf(yield* call("check_skill", target));
    assert.match(refusal, /new check needs a key\. The tool get_key makes one/);
    assert.deepEqual(reviews, []);

    const { key } = read(Schema.Struct({ key: Schema.String }), yield* call("get_key", {}));
    assert.equal((yield* call("check_skill", { ...target, key })).isError, false);
    assert.deepEqual(reviews, ["notes"]);
    // Without a key, nobody can tell that this was checked a moment ago.
    assert.equal(refusalOf(yield* call("check_skill", target)), refusal);
  })
);

it.live("mcp: without a key, an agent can read what was checked on an earlier day", () =>
  Effect.gen(function* () {
    const world = publishNotes();
    const storage = yield* lastingStorage;
    const { repo, commit, folder, kind } = yield* TestClock.setTime(Date.now() - DAY).pipe(
      Effect.andThen(openWebsite(world, storage)),
      Effect.flatMap(({ check }) => check("someone/skills")),
      Effect.provide(TestClock.layer())
    );
    const call = yield* connect(startFunction(world, storage));
    const result = yield* call("check_skill", targetOf({ repo, commit, folder, kind }));
    assert.equal(read(CheckResult, result).colour, "green");
  })
);

it.live("mcp: one address does not get key after key", () =>
  Effect.gen(function* () {
    const call = yield* connect(startFunction(createWorld()));
    yield* Effect.forEach(Array.from({ length: KEYS_PER_ADDRESS }), () => call("get_key", {}));
    assert.match(refusalOf(yield* call("get_key", {})), /Too many new keys/);
  })
);

it.live("mcp: a wrong key is refused, and says how to get another one", () =>
  Effect.gen(function* () {
    const website = startFunction(publishNotes());
    const call = yield* connect(website, { authorization: "Bearer wrong" });
    const refusal = refusalOf(yield* call("check_skill", yield* findNotes(call)));
    assert.match(refusal, /unknown or has expired.*get_key/);
  })
);

it.live("mcp: when agents used up their budget, people can still check", () =>
  Effect.gen(function* () {
    const world = publishNotes();
    const website = startFunction(world, undefined, { checksPerDay: 0 });
    const call = yield* connectWithKey(website);
    const target = yield* findNotes(call);
    assert.match(refusalOf(yield* call("check_skill", target)), /All agents together/);
    const query = new URLSearchParams({ ...target });
    const response = yield* Effect.promise(() =>
      website.fetch(new Request(`${WEBSITE}/api/check?${query}`))
    );
    assert.equal(response.status, 200);
  })
);

it.live("mcp: a link that leads nowhere is explained", () =>
  Effect.gen(function* () {
    const call = yield* connect(startFunction(createWorld()));
    assert.match(
      refusalOf(yield* call("find_skills", { link: "no link" })),
      /not a link to a skill/
    );
  })
);

/** Sends one message without a client. */
const send = (body: object, headers: Headers): Effect.Effect<Response> =>
  Effect.promise(() =>
    startFunction(createWorld()).fetch(
      new Request(`${WEBSITE}/mcp`, {
        method: "POST",
        headers: {
          ...VISITOR,
          accept: "application/json, text/event-stream",
          "content-type": "application/json",
          ...headers,
        },
        body: JSON.stringify(body),
      })
    )
  );

it.live("mcp: an app can go on with a session from before the last deployment", () =>
  Effect.gen(function* () {
    const question = { jsonrpc: "2.0", id: 1, method: "tools/list" };
    const response = yield* send(question, {
      "mcp-protocol-version": "2025-11-25",
      "mcp-session-id": "from-another-copy",
      "content-length": String(JSON.stringify(question).length),
    });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("mcp-session-id"), null);
    assert.match(yield* Effect.promise(() => response.text()), /find_skills/);
  })
);

it.live("mcp: a website cannot use it from a visitor's browser", () =>
  Effect.gen(function* () {
    assert.equal((yield* send({}, { origin: "https://other.example" })).status, 403);
  })
);
