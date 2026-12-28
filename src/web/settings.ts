import { Config } from "effect";

const HAIKU = "anthropic/claude-haiku-5.5";

export const gatewayKey = Config.Redacted("AI_GATEWAY_API_KEY");

const shared = {
  githubToken: Config.Redacted("GITHUB_TOKEN"),
  /** Any model that Vercel's AI Gateway offers. */
  model: Config.NonEmptyString("REVIEW_MODEL").pipe(Config.withDefault(HAIKU)),
  questionsPerDay: Config.Int("QUESTIONS_PER_DAY").pipe(Config.withDefault(300)),
};

/** A website for everyone has its own key. It must never use the Claude Code of its owner. */
export const publicSettings = Config.all({ ...shared, gatewayKey });

export const localSettings = Config.all({
  ...shared,
  gatewayKey: Config.option(gatewayKey),
  port: Config.Port("PORT").pipe(Config.withDefault(3000)),
});
