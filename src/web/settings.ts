import { Config } from "effect";

const claudeKey = Config.Redacted("ANTHROPIC_API_KEY");

const shared = {
  githubToken: Config.Redacted("GITHUB_TOKEN"),
  questionsPerDay: Config.Int("QUESTIONS_PER_DAY").pipe(Config.withDefault(300)),
};

/** A website for everyone has its own key. It must never use the Claude Code of its owner. */
export const publicSettings = Config.all({ ...shared, claudeKey });

export const localSettings = Config.all({
  ...shared,
  claudeKey: Config.option(claudeKey),
  port: Config.Port("PORT").pipe(Config.withDefault(3000)),
});
