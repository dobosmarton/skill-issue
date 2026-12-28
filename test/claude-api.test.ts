import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { text } from "node:stream/consumers";
import { it } from "@effect/vitest";
import { Effect, Layer, Schema } from "effect";
import type { Scope } from "effect";
import { Claude } from "../src/core/claude.ts";
import type { ClaudeUnavailable } from "../src/core/claude.ts";
import { claudeApi } from "../src/web/claude-api.ts";
import { memoryLimiter } from "../src/web/visitor-limits.ts";

type Reply = Readonly<{ stop_reason: string; text: string }>;
type PretendApi = Readonly<{ baseURL: string; requests: string[] }>;

const QUESTION = {
  instructions: "Answer in one word.",
  prompt: "What is evil.example?",
  jsonSchema: { type: "object" },
  answer: Schema.Struct({ word: Schema.String }),
};
const ANSWER = JSON.stringify({ word: "Website" });

/** Answers like the Claude API and remembers what it was asked. */
const startPretendApi = (reply: Reply): Effect.Effect<PretendApi, never, Scope.Scope> =>
  Effect.acquireRelease(
    Effect.promise(async () => {
      const requests: string[] = [];
      const server = createServer(async (request, response) => {
        requests.push(await text(request));
        response.setHeader("content-type", "application/json");
        response.end(
          JSON.stringify({
            id: "msg_1",
            type: "message",
            role: "assistant",
            model: "claude-haiku-5-5",
            content: [{ type: "text", text: reply.text }],
            stop_reason: reply.stop_reason,
            stop_sequence: null,
            usage: { input_tokens: 1, output_tokens: 1 },
          })
        );
      });
      await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
      return { server, requests };
    }),
    ({ server }) => Effect.sync(() => server.close())
  ).pipe(
    Effect.map(({ server, requests }) => {
      const { port }: Pick<AddressInfo, "port"> = Object(server.address());
      return { baseURL: `http://127.0.0.1:${port}`, requests };
    })
  );

const claudeAt = (baseURL: string, questionsPerDay = 5): Layer.Layer<Claude> =>
  claudeApi({ apiKey: "test", questionsPerDay, baseURL }).pipe(Layer.provide(memoryLimiter));

const ask: Effect.Effect<string, ClaudeUnavailable, Claude> = Claude.pipe(
  Effect.flatMap((claude) => claude.ask(QUESTION)),
  Effect.map(({ word }) => word)
);

it.live("Claude API: an answer comes from Haiku, without tools", () =>
  Effect.gen(function* () {
    const api = yield* startPretendApi({ stop_reason: "end_turn", text: ANSWER });
    assert.equal(yield* ask.pipe(Effect.provide(claudeAt(api.baseURL))), "Website");
    const sent = JSON.parse(api.requests[0] ?? "{}");
    assert.equal(sent.model, "claude-haiku-5-5");
    assert.equal(sent.output_config.format.type, "json_schema");
    assert.equal(sent.tools, undefined);
    assert.match(sent.messages[0].content, /evil\.example/);
  })
);

it.live("Claude API: an answer that was cut off, refused or has another shape is none", () =>
  Effect.gen(function* () {
    const replies = [
      { stop_reason: "refusal", text: ANSWER },
      { stop_reason: "max_tokens", text: ANSWER },
      { stop_reason: "end_turn", text: "{}" },
    ];
    const problems = yield* Effect.forEach(replies, (reply) =>
      startPretendApi(reply).pipe(
        Effect.flatMap((api) => ask.pipe(Effect.provide(claudeAt(api.baseURL)), Effect.flip))
      )
    );
    assert.deepEqual(new Set(problems.map(({ _tag }) => _tag)), new Set(["ClaudeUnavailable"]));
  })
);

it.live("Claude API: no more questions are asked than the daily limit", () =>
  Effect.gen(function* () {
    const api = yield* startPretendApi({ stop_reason: "end_turn", text: ANSWER });
    yield* ask.pipe(Effect.andThen(Effect.flip(ask)), Effect.provide(claudeAt(api.baseURL, 1)));
    assert.equal(api.requests.length, 1);
  })
);
