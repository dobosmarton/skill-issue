import Anthropic from "@anthropic-ai/sdk";
import { Effect, Layer, Schema } from "effect";
import { RateLimiter } from "effect/persistence";
import { REVIEW_INSTRUCTIONS, REVIEW_JSON_SCHEMA, reviewPrompt } from "../core/review-prompt.ts";
import { checkQuotes, Review, Reviewer, ReviewUnavailable } from "../core/reviewer.ts";
import type { ReviewRequest } from "../core/reviewer.ts";

type Options = Readonly<{
  apiKey: string;
  /** Bounds what the website can cost. After that, reports show only the facts. */
  reviewsPerDay: number;
  /** Replaced in tests. */
  baseURL?: string;
}>;

/** The model behind `claude --model haiku`, which the plugin uses. */
const MODEL = "claude-haiku-5-5";
const MAX_ANSWER_TOKENS = 16_000;
const TIMEOUT_MS = 75_000;

const unavailable = (reason: string): ReviewUnavailable => new ReviewUnavailable({ reason });

const requestFor = (
  request: ReviewRequest
): Anthropic.Messages.MessageCreateParamsNonStreaming => ({
  model: MODEL,
  max_tokens: MAX_ANSWER_TOKENS,
  system: REVIEW_INSTRUCTIONS,
  messages: [{ role: "user", content: reviewPrompt(request) }],
  output_config: {
    effort: "medium",
    format: { type: "json_schema", schema: REVIEW_JSON_SCHEMA },
  },
});

const readAnswer = ({
  stop_reason,
  content,
}: Anthropic.Message): Effect.Effect<Review, ReviewUnavailable> => {
  if (stop_reason !== "end_turn") return Effect.fail(unavailable(`stopped: ${stop_reason}`));
  const text = content.flatMap((block) => (block.type === "text" ? [block.text] : [])).join("");
  return Schema.decodeUnknownEffect(Schema.fromJsonString(Review))(text).pipe(
    Effect.mapError((error) => unavailable(error.message))
  );
};

const askClaude = Effect.fnUntraced(function* (
  client: Anthropic,
  request: ReviewRequest
): Effect.fn.Return<Review, ReviewUnavailable> {
  const message = yield* Effect.tryPromise({
    try: (signal) => client.messages.create(requestFor(request), { signal }),
    catch: (error) => unavailable(error instanceof Error ? error.message : String(error)),
  });
  return checkQuotes(request.texts, yield* readAnswer(message));
});

/** Asks Claude through the API. Like in the plugin, the model gets no tools. */
export const claudeApiReviewer = ({
  apiKey,
  reviewsPerDay,
  baseURL,
}: Options): Layer.Layer<Reviewer, never, RateLimiter.RateLimiter> =>
  Layer.effect(
    Reviewer,
    Effect.gen(function* () {
      const limiter = yield* RateLimiter.RateLimiter;
      const address = baseURL === undefined ? {} : { baseURL };
      const client = new Anthropic({ apiKey, timeout: TIMEOUT_MS, maxRetries: 1, ...address });
      const takePlace = limiter
        .consume({ key: "reviews", limit: reviewsPerDay, window: "1 day", onExceeded: "fail" })
        .pipe(Effect.mapError((error) => unavailable(error.message)));
      return {
        review: (request) =>
          takePlace.pipe(
            Effect.andThen(askClaude(client, request)),
            Effect.tapError(({ reason }) => Effect.logWarning(`No review: ${reason}`))
          ),
      };
    })
  );
