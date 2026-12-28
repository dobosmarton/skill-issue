import { Effect, Layer } from "effect";
import { RateLimiter } from "effect/persistence";
import { AiModel, unavailable } from "../core/ai-model.ts";

/** Bounds what a model can cost. After that, reports show only the facts. */
export const limitQuestions = (
  questionsPerDay: number
): Layer.Layer<AiModel, never, AiModel | RateLimiter.RateLimiter> =>
  Layer.effect(
    AiModel,
    Effect.gen(function* () {
      const model = yield* AiModel;
      const limiter = yield* RateLimiter.RateLimiter;
      const countQuestion = limiter
        .consume({ key: "questions", limit: questionsPerDay, window: "1 day", onExceeded: "fail" })
        .pipe(
          Effect.tapError(() => Effect.logWarning("No review: today's questions are used up")),
          Effect.mapError(unavailable)
        );
      return AiModel.of({
        ask: (question) => countQuestion.pipe(Effect.andThen(model.ask(question))),
      });
    })
  );
