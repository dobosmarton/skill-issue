import { Context, Schema } from "effect";
import type { Effect } from "effect";

export type AnyAnswer = Schema.ConstraintDecoder<unknown>;

/** One question to the model, with the shape that its answer must have. */
export type Question<S extends AnyAnswer> = Readonly<{
  instructions: string;
  prompt: string;
  jsonSchema: Schema.JsonObject;
  answer: S;
}>;

export class AiModelUnavailable extends Schema.TaggedError<AiModelUnavailable>()(
  "AiModelUnavailable",
  { reason: Schema.String }
) {}

/** Turns whatever went wrong while asking into "no answer". */
export const unavailable = ({ message }: Error): AiModelUnavailable =>
  new AiModelUnavailable({ reason: message });

/**
 * The model that reviews skills, whoever makes it and however it is reached. It gets no tools, so
 * that nothing in a text it is shown can make it act.
 */
export class AiModel extends Context.Service<
  AiModel,
  {
    readonly ask: <S extends AnyAnswer>(
      question: Question<S>
    ) => Effect.Effect<S["Type"], AiModelUnavailable>;
  }
>()("skill-issue/core/AiModel") {}
