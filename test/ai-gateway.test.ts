import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { Effect, Layer, Redacted, Schema } from "effect";
import { AiModel } from "../src/core/ai-model.ts";
import type { AiModelUnavailable } from "../src/core/ai-model.ts";
import { aiGateway } from "../src/web/ai-gateway.ts";
import { limitQuestions } from "../src/web/question-limit.ts";
import { gatewayToken } from "../src/web/vercel/gateway-token.ts";
import { memoryLimiter } from "../src/web/visitor-limits.ts";
import { bodyOf, pretendInternet } from "./pretend-internet.ts";

type Reply = Readonly<{ status?: number; finishReason?: string; content?: string | null }>;
type Sent = Readonly<{ address: string; key: string | undefined; body: string }>;
type Key = Effect.Effect<Redacted.Redacted, AiModelUnavailable>;
type PretendGateway = Readonly<{ model: Layer.Layer<AiModel>; requests: readonly Sent[] }>;

const MODEL = "somebody/open-model";
const KEY = "pretend-key";
const QUESTION = {
  instructions: "Answer in one word.",
  prompt: "What is evil.example?",
  jsonSchema: { type: "object" },
  answer: Schema.Struct({ word: Schema.String }),
};
const ANSWER = JSON.stringify({ word: "Website" });

const toResponse = ({ status = 200, finishReason = "stop", content = ANSWER }: Reply): Response =>
  Response.json(
    {
      id: "gen_1",
      object: "chat.completion",
      created: 1,
      model: MODEL,
      choices: [{ index: 0, message: { role: "assistant", content }, finish_reason: finishReason }],
      usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
    },
    { status }
  );

/** A gateway that gives these replies one after the other, the last one again and again. */
const pretendGateway = (...replies: readonly Reply[]): PretendGateway =>
  gatewayWithKey(Effect.succeed(Redacted.make(KEY)), replies);

const gatewayWithKey = (key: Key, replies: readonly Reply[]): PretendGateway => {
  const requests: Sent[] = [];
  const internet = pretendInternet((request, { href }) => {
    const reply = replies[requests.length] ?? replies.at(-1) ?? {};
    requests.push({ address: href, key: request.headers["authorization"], body: bodyOf(request) });
    return toResponse(reply);
  });
  const gateway = aiGateway({ key, model: MODEL });
  return { model: gateway.pipe(Layer.provide(internet)), requests };
};

const ask: Effect.Effect<string, AiModelUnavailable, AiModel> = AiModel.pipe(
  Effect.flatMap((model) => model.ask(QUESTION)),
  Effect.map(({ word }) => word)
);

it.effect("AI gateway: the chosen model answers, without tools", () =>
  Effect.gen(function* () {
    const { model, requests } = pretendGateway({});
    assert.equal(yield* ask.pipe(Effect.provide(model)), "Website");
    const [sent] = requests;
    assert.equal(sent?.address, "https://ai-gateway.vercel.sh/v1/chat/completions");
    assert.equal(sent.key, `Bearer ${KEY}`);
    assert.deepEqual(JSON.parse(sent.body), {
      model: MODEL,
      max_tokens: 16_000,
      messages: [
        { role: "system", content: QUESTION.instructions },
        { role: "user", content: QUESTION.prompt },
      ],
      response_format: {
        type: "json_schema",
        json_schema: { name: "answer", schema: QUESTION.jsonSchema, strict: true },
      },
    });
  })
);

it.effect.each<Reply & { what: string }>([
  { what: "was refused", finishReason: "content_filter" },
  { what: "was cut off", finishReason: "length" },
  { what: "has another shape", content: "{}" },
  { what: "is no JSON", content: "It is a website." },
  { what: "is empty", content: null },
  { what: "never came, because the key is wrong", status: 401 },
  { what: "never came, because the budget is used up", status: 402 },
  { what: "never came, because there is no such model", status: 404 },
])("AI gateway: an answer that $what is none", (reply) =>
  Effect.gen(function* () {
    const { model, requests } = pretendGateway(reply);
    const { _tag, reason } = yield* ask.pipe(Effect.provide(model), Effect.flip);
    assert.equal(_tag, "AiModelUnavailable");
    assert.ok(!reason.includes(KEY));
    assert.equal(requests.length, 1);
  })
);

it.live("AI gateway: a busy model is asked once more", () =>
  Effect.gen(function* () {
    const { model, requests } = pretendGateway({ status: 503 }, {});
    assert.equal(yield* ask.pipe(Effect.provide(model)), "Website");
    assert.equal(requests.length, 2);
  })
);

const visitWith = (headers: Record<string, string>): Request =>
  new Request("https://skill-issue.example/api/check", { headers });

it.effect("AI gateway: on Vercel, every question carries the newest token", () =>
  Effect.gen(function* () {
    const token = gatewayToken();
    const { model, requests } = gatewayWithKey(token.newest, [{}]);
    yield* Effect.gen(function* () {
      token.takeFrom(visitWith({ "x-vercel-oidc-token": "first" }));
      yield* ask;
      token.takeFrom(visitWith({ "x-vercel-oidc-token": "second" }));
      token.takeFrom(visitWith({}));
      yield* ask;
    }).pipe(Effect.provide(model));
    assert.deepEqual(
      requests.map(({ key }) => key),
      ["Bearer first", "Bearer second"]
    );
  })
);

it.effect("AI gateway: without a token from Vercel, nothing is asked", () =>
  Effect.gen(function* () {
    const { model, requests } = gatewayWithKey(gatewayToken().newest, [{}]);
    const { _tag } = yield* ask.pipe(Effect.provide(model), Effect.flip);
    assert.equal(_tag, "AiModelUnavailable");
    assert.equal(requests.length, 0);
  })
);

it.effect("question limit: no more questions are asked than allowed in a day", () =>
  Effect.gen(function* () {
    const { model, requests } = pretendGateway({});
    const limited = limitQuestions(1).pipe(Layer.provide(model), Layer.provide(memoryLimiter));
    yield* ask.pipe(Effect.andThen(Effect.flip(ask)), Effect.provide(limited));
    assert.equal(requests.length, 1);
  })
);
