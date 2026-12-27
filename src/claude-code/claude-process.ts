import { tmpdir } from "node:os";
import { Effect, Layer, Schema, Stream } from "effect";
import { ChildProcess } from "effect/process";
import type { ChildProcessSpawner } from "effect/process/ChildProcessSpawner";
import { Claude, ClaudeUnavailable } from "../core/claude.ts";
import type { Question } from "../core/claude.ts";

/** No tools, and none of the user's settings, skills or plugins. */
const FLAGS = ["-p", "--strict-mcp-config", "--disable-slash-commands", "--no-session-persistence"];
const OPTIONS = {
  "--model": "haiku",
  "--tools": "",
  "--setting-sources": "",
  "--output-format": "json",
};
/** The user's own setting would make answers slower. This also wins over the `--effort` option. */
const ENVIRONMENT = { CLAUDE_CODE_EFFORT_LEVEL: "medium" };
const TIMEOUT = "75 seconds";

type AnyAnswer = Schema.ConstraintDecoder<unknown>;

const unavailable = ({ message }: Error): ClaudeUnavailable =>
  new ClaudeUnavailable({ reason: message });

const argumentsFor = ({ instructions, jsonSchema }: Question<AnyAnswer>): readonly string[] => {
  const question = {
    "--system-prompt": instructions,
    "--json-schema": JSON.stringify(jsonSchema),
  };
  return [...FLAGS, ...Object.entries({ ...OPTIONS, ...question }).flat()];
};

const ClaudeOutput = Schema.fromJsonString(
  Schema.Struct({
    is_error: Schema.Boolean,
    structured_output: Schema.optionalKey(Schema.Unknown),
  })
);

const runClaude = Effect.fnUntraced(
  function* (command: string, question: Question<AnyAnswer>) {
    const claude = yield* ChildProcess.make(command, argumentsFor(question), {
      cwd: tmpdir(),
      env: ENVIRONMENT,
      extendEnv: true,
      stdin: Stream.make(new TextEncoder().encode(question.prompt)),
      stderr: "ignore",
    });
    const text = yield* claude.stdout.pipe(Stream.decodeText(), Stream.mkString);
    const { is_error, structured_output } = yield* Schema.decodeUnknownEffect(ClaudeOutput)(text);
    if (is_error) return yield* new ClaudeUnavailable({ reason: "Claude gave no answer" });
    return structured_output;
  },
  Effect.scoped,
  Effect.timeout(TIMEOUT),
  Effect.mapError(unavailable)
);

const askClaude = <S extends AnyAnswer>(
  command: string,
  question: Question<S>
): Effect.Effect<S["Type"], ClaudeUnavailable, ChildProcessSpawner> =>
  runClaude(command, question).pipe(
    Effect.flatMap((answer) =>
      Schema.decodeUnknownEffect(question.answer)(answer).pipe(Effect.mapError(unavailable))
    )
  );

/** Asks Claude through the user's own Claude Code login. */
export const claudeProcess = (
  findCommand: Effect.Effect<string, never, ChildProcessSpawner>
): Layer.Layer<Claude, never, ChildProcessSpawner> =>
  Layer.effect(
    Claude,
    Effect.gen(function* () {
      const services = yield* Effect.context<ChildProcessSpawner>();
      return {
        ask: (question) =>
          findCommand.pipe(
            Effect.flatMap((command) => askClaude(command, question)),
            Effect.provideContext(services)
          ),
      };
    })
  );
