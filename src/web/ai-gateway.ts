import { OpenAiClient, OpenAiConfig } from "@effect/ai-openai-compat";
import { Effect, Layer, Schedule, Schema } from "effect";
import type { Redacted } from "effect";
import { HttpClient, HttpClientRequest } from "effect/http";
import { AiModel, AiModelUnavailable, unavailable } from "../core/ai-model.ts";
import type { AnyAnswer, Question } from "../core/ai-model.ts";

type Options = Readonly<{
  /** Looked up for every question, because what Vercel gives its own functions expires. */
  key: Effect.Effect<Redacted.Redacted, AiModelUnavailable>;
  /** As https://ai-gateway.vercel.sh/v1/models names it, such as "anthropic/claude-haiku-5.5". */
  model: string;
}>;

const ADDRESS = "https://ai-gateway.vercel.sh/v1";
const MAX_ANSWER_TOKENS = 16_000;
const TIMEOUT = "75 seconds";
const RETRY = { times: 1, schedule: Schedule.spaced("1 second") };

/**
 * How hard the model should think is left to its own default. Models have different names for it,
 * and the default of Haiku is "medium", like in the plugin.
 */
const requestFor = (
  model: string,
  { instructions, prompt, jsonSchema }: Question<AnyAnswer>
): OpenAiClient.CreateResponseRequestJson => ({
  model,
  max_tokens: MAX_ANSWER_TOKENS,
  messages: [
    { role: "system", content: instructions },
    { role: "user", content: prompt },
  ],
  response_format: {
    type: "json_schema",
    json_schema: { name: "answer", schema: jsonSchema, strict: true },
  },
});

/** Only a finished answer counts. One that was cut off or refused has another reason to stop. */
const readAnswer = <S extends AnyAnswer>(
  answer: S,
  { choices }: OpenAiClient.CreateResponse200
): Effect.Effect<S["Type"], AiModelUnavailable> => {
  const [choice] = choices;
  if (choice?.finish_reason !== "stop") {
    return new AiModelUnavailable({ reason: `stopped: ${choice?.finish_reason}` });
  }
  return Schema.decodeUnknownEffect(Schema.fromJsonString(answer))(choice.message?.content).pipe(
    Effect.mapError(unavailable)
  );
};

const askGateway = <S extends AnyAnswer>(
  client: OpenAiClient.Service,
  { key, model }: Options,
  question: Question<S>
): Effect.Effect<S["Type"], AiModelUnavailable> =>
  key.pipe(
    Effect.flatMap((current) =>
      client
        .createResponse(requestFor(model, question))
        .pipe(
          OpenAiConfig.withClientTransform(
            HttpClient.mapRequest(HttpClientRequest.bearerToken(current))
          ),
          Effect.timeout(TIMEOUT),
          Effect.mapError(unavailable)
        )
    ),
    Effect.flatMap(([response]) => readAnswer(question.answer, response)),
    Effect.tapError(({ reason }) => Effect.logWarning(`No answer from ${model}: ${reason}`))
  );

/** Asks any model that Vercel's AI Gateway offers. Like in the plugin, it gets no tools. */
export const aiGateway = (options: Options): Layer.Layer<AiModel, never, HttpClient.HttpClient> =>
  Layer.effect(
    AiModel,
    Effect.gen(function* () {
      const client = yield* OpenAiClient.OpenAiClient;
      yield* Effect.logInfo(`Reviews are written by ${options.model}`);
      return AiModel.of({ ask: (question) => askGateway(client, options, question) });
    })
  ).pipe(
    Layer.provide(
      OpenAiClient.layer({
        apiUrl: ADDRESS,
        transformClient: HttpClient.retryTransient(RETRY),
      })
    )
  );
