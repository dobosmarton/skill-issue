import { Config } from "effect";

const HAIKU = "anthropic/claude-haiku-5.5";

export const gatewayKey = Config.Redacted("AI_GATEWAY_API_KEY");

const shared = {
  githubToken: Config.Redacted("GITHUB_TOKEN"),
  /** Any model that Vercel's AI Gateway offers. */
  model: Config.NonEmptyString("REVIEW_MODEL").pipe(Config.withDefault(HAIKU)),
  questionsPerDay: Config.Int("QUESTIONS_PER_DAY").pipe(Config.withDefault(300)),
  /** For all agents together, so that enough is left for people. */
  agentChecksPerDay: Config.Int("AGENT_CHECKS_PER_DAY").pipe(Config.withDefault(50)),
};

/** Vercel sets both when a database from Upstash is added to the project. */
const database = Config.all({
  url: Config.NonEmptyString("KV_REST_API_URL"),
  token: Config.Redacted("KV_REST_API_TOKEN"),
});

/** A website for everyone. Vercel signs it in to the AI Gateway, so it has no key for that. */
export const publicSettings = Config.all({ ...shared, database: Config.option(database) });

/** Only there while Vercel builds. The running website gets a new one with every request. */
export const vercelBuildToken = Config.Redacted("VERCEL_OIDC_TOKEN");

export const localSettings = Config.all({
  ...shared,
  gatewayKey: Config.option(gatewayKey),
  port: Config.Port("PORT").pipe(Config.withDefault(3000)),
});
