import { Config } from "effect";

const HAIKU = "anthropic/claude-haiku-5.5";

export const gatewayKey = Config.Redacted("AI_GATEWAY_API_KEY");

const shared = {
  githubToken: Config.Redacted("GITHUB_TOKEN"),
  /** Any model that Vercel's AI Gateway offers. */
  model: Config.NonEmptyString("REVIEW_MODEL").pipe(Config.withDefault(HAIKU)),
  questionsPerDay: Config.Int("QUESTIONS_PER_DAY").pipe(Config.withDefault(300)),
};

/** A website for everyone. Vercel signs it in to the AI Gateway, so it has no key for that. */
export const publicSettings = Config.all(shared);

/** Only there while Vercel builds. The running website gets a new one with every request. */
export const vercelBuildToken = Config.Redacted("VERCEL_OIDC_TOKEN");

export const localSettings = Config.all({
  ...shared,
  gatewayKey: Config.option(gatewayKey),
  port: Config.Port("PORT").pipe(Config.withDefault(3000)),
});
