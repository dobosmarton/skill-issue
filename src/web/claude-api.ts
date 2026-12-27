import Anthropic from "@anthropic-ai/sdk";
import { Effect, Layer, Schema } from "effect";
import { RateLimiter } from "effect/persistence";
import { Claude, ClaudeUnavailable } from "../core/claude.ts";
import type { Question } from "../core/claude.ts";

type Options = Readonly<{
  apiKey: string;
  /** Bounds what the website can cost. After that, reports show only the facts. */
  questionsPerDay: number;
  /** Replaced in tests. */
  baseURL?: string;
}>;

type AnyAnswer = Schema.ConstraintDecoder<unknown>;

/** The model behind `claude --model haiku`, which the plugin uses. */
const MODEL = "claude-haiku-5-5";
const MAX_ANSWER_TOKENS = 16_000;
const TIMEOUT_MS = 75_000;

const unavailable = (reason: string): ClaudeUnavailable => new ClaudeUnavailable({ reason });

const requestFor = ({
  instructions,
  prompt,
  jsonSchema,
}: Question<AnyAnswer>): Anthropic.Messages.MessageCreateParamsNonStreaming => ({
  model: MODEL,
  max_tokens: MAX_ANSWER_TOKENS,
  system: instructions,
  messages: [{ role: "user", content: prompt }],
  output_config: { effort: "medium", format: { type: "json_schema", schema: jsonSchema } },
});

const readAnswer = <S extends AnyAnswer>(
  answer: S,
  { stop_reason, content }: Anthropic.Message
): Effect.Effect<S["Type"], ClaudeUnavailable> => {
  if (stop_reason !== "end_turn") return Effect.fail(unavailable(`stopped: ${stop_reason}`));
  const text = content.flatMap((block) => (block.type === "text" ? [block.text] : [])).join("");
  return Schema.decodeUnknownEffect(Schema.fromJsonString(answer))(text).pipe(
    Effect.mapError((error) => unavailable(error.message))
  );
};

const askClaude = <S extends AnyAnswer>(
  client: Anthropic,
  question: Question<S>
): Effect.Effect<S["Type"], ClaudeUnavailable> =>
  Effect.tryPromise({
    try: (signal) => client.messages.create(requestFor(question), { signal }),
    catch: (error) => unavailable(error instanceof Error ? error.message : String(error)),
  }).pipe(Effect.flatMap((message) => readAnswer(question.answer, message)));

/** Asks Claude through the API. Like in the plugin, the model gets no tools. */
export const claudeApi = ({
  apiKey,
  questionsPerDay,
  baseURL,
}: Options): Layer.Layer<Claude, never, RateLimiter.RateLimiter> =>
  Layer.effect(
    Claude,
    Effect.gen(function* () {
      const limiter = yield* RateLimiter.RateLimiter;
      const address = baseURL === undefined ? {} : { baseURL };
      const client = new Anthropic({ apiKey, timeout: TIMEOUT_MS, maxRetries: 1, ...address });
      const takePlace = limiter
        .consume({ key: "questions", limit: questionsPerDay, window: "1 day", onExceeded: "fail" })
        .pipe(Effect.mapError((error) => unavailable(error.message)));
      return {
        ask: (question) =>
          takePlace.pipe(
            Effect.andThen(askClaude(client, question)),
            Effect.tapError(({ reason }) => Effect.logWarning(`No answer from Claude: ${reason}`))
          ),
      };
    })
  );
