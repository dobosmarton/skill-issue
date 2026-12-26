import { tmpdir } from "node:os";
import { Effect, Layer, Schema, Stream } from "effect";
import { ChildProcess } from "effect/process";
import type { ChildProcessSpawner } from "effect/process/ChildProcessSpawner";
import { REVIEW_INSTRUCTIONS, REVIEW_JSON_SCHEMA, reviewPrompt } from "../core/review-prompt.ts";
import { checkQuotes, Review, Reviewer, ReviewUnavailable } from "../core/reviewer.ts";
import type { ReviewRequest } from "../core/reviewer.ts";

/** No tools, and none of the user's settings, skills or plugins. */
const FLAGS = ["-p", "--strict-mcp-config", "--disable-slash-commands", "--no-session-persistence"];
const OPTIONS = {
  "--model": "haiku",
  "--tools": "",
  "--setting-sources": "",
  "--system-prompt": REVIEW_INSTRUCTIONS,
  "--output-format": "json",
  "--json-schema": JSON.stringify(REVIEW_JSON_SCHEMA),
};
const ARGUMENTS = [...FLAGS, ...Object.entries(OPTIONS).flat()];
/** The user's own setting would make reviews slower. This also wins over the `--effort` option. */
const ENVIRONMENT = { CLAUDE_CODE_EFFORT_LEVEL: "medium" };
const TIMEOUT = "75 seconds";

const ClaudeOutput = Schema.fromJsonString(
  Schema.Struct({ is_error: Schema.Boolean, structured_output: Schema.optionalKey(Review) })
);

const askClaude = Effect.fnUntraced(
  function* (command: string, request: ReviewRequest) {
    const claude = yield* ChildProcess.make(command, ARGUMENTS, {
      cwd: tmpdir(),
      env: ENVIRONMENT,
      extendEnv: true,
      stdin: Stream.make(new TextEncoder().encode(reviewPrompt(request))),
      stderr: "ignore",
    });
    const output = yield* claude.stdout.pipe(Stream.decodeText(), Stream.mkString);
    const answer = yield* Schema.decodeUnknownEffect(ClaudeOutput)(output);
    if (answer.is_error || !answer.structured_output) {
      return yield* new ReviewUnavailable({ reason: "Claude gave no answer" });
    }
    return checkQuotes(request.texts, answer.structured_output);
  },
  Effect.scoped,
  Effect.timeout(TIMEOUT),
  Effect.mapError((error) => new ReviewUnavailable({ reason: error.message }))
);

/**
 * Asks Claude through the user's own Claude Code login. The model gets no tools, settings, skills
 * or plugins, so nothing in the reviewed text can make it act.
 */
export const claudeReviewer = (
  findCommand: Effect.Effect<string, never, ChildProcessSpawner>
): Layer.Layer<Reviewer, never, ChildProcessSpawner> =>
  Layer.effect(
    Reviewer,
    Effect.gen(function* () {
      const services = yield* Effect.context<ChildProcessSpawner>();
      return {
        review: (request) =>
          findCommand.pipe(
            Effect.flatMap((command) => askClaude(command, request)),
            Effect.provideContext(services)
          ),
      };
    })
  );
