import { Context, Schema } from "effect";
import type { Effect } from "effect";

/** One question to Claude, with the shape that its answer must have. */
export type Question<S extends Schema.ConstraintDecoder<unknown>> = Readonly<{
  instructions: string;
  prompt: string;
  jsonSchema: Readonly<Record<string, unknown>>;
  answer: S;
}>;

export class ClaudeUnavailable extends Schema.TaggedError<ClaudeUnavailable>()(
  "ClaudeUnavailable",
  { reason: Schema.String }
) {}

/** Claude without any tools, so that nothing in a text it is shown can make it act. */
export class Claude extends Context.Service<
  Claude,
  {
    readonly ask: <S extends Schema.ConstraintDecoder<unknown>>(
      question: Question<S>
    ) => Effect.Effect<S["Type"], ClaudeUnavailable>;
  }
>()("skill-issue/core/Claude") {}
