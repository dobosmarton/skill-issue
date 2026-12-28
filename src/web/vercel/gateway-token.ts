import { Effect, Redacted } from "effect";
import { AiModelUnavailable } from "../../core/ai-model.ts";

const HEADER = "x-vercel-oidc-token";

export type GatewayToken = Readonly<{
  /** Keeps the token that came with a request. */
  takeFrom: (request: Request) => void;
  newest: Effect.Effect<Redacted.Redacted, AiModelUnavailable>;
}>;

/**
 * Signs the website in to Vercel's AI Gateway without a key. Vercel sends a token with every
 * request. It belongs to the website, not to the visitor, and Vercel replaces it within the hour,
 * so every question to the model takes the newest one.
 */
export const gatewayToken = (): GatewayToken => {
  let token: Redacted.Redacted | undefined;
  return {
    takeFrom: ({ headers }): void => {
      const sent = headers.get(HEADER);
      if (sent) token = Redacted.make(sent);
    },
    newest: Effect.suspend(() =>
      token === undefined
        ? new AiModelUnavailable({ reason: "Vercel sent no token for its AI Gateway" })
        : Effect.succeed(token)
    ),
  };
};
