import { createHash } from "node:crypto";
import { Effect, Exit } from "effect";
import type { Duration, Schema, Scope } from "effect";
import { Persistable, PersistedCache } from "effect/persistence";
import type { Persistence } from "effect/persistence";
import { Unanswered } from "./unanswered.ts";

type Ask<A> = (question: string) => Effect.Effect<A, Unanswered>;

const REMEMBER_FOR = "7 days";
const RETRY_AFTER = "10 minutes";
const MAX_IN_MEMORY = 1_000;

/** Questions can be long and contain anything, so files are named after their hash. */
const fileName = (question: string): string => createHash("sha256").update(question).digest("hex");

/**
 * Asks a source, and remembers the answer on disk for a week. When the source is down it is asked
 * again after ten minutes. Without working storage it still asks, every time.
 */
export const remembered = Effect.fnUntraced(function* <S extends Schema.Codec<unknown, unknown>>(
  source: string,
  answer: S,
  ask: Ask<S["Type"]>,
  rememberFor: Duration.Input = REMEMBER_FOR
): Effect.fn.Return<Ask<S["Type"]>, never, Persistence.Persistence | Scope.Scope> {
  class Question extends Persistable.Class<{ payload: { text: string } }>()("Question", {
    primaryKey: ({ text }) => fileName(text),
    success: answer,
    error: Unanswered,
  }) {}
  const timeToLive = (exit: Exit.Exit<unknown, unknown>): Duration.Input =>
    Exit.isSuccess(exit) ? rememberFor : RETRY_AFTER;
  const cache = yield* PersistedCache.make((question: Question) => ask(question.text), {
    storeId: source,
    timeToLive,
    inMemoryTTL: timeToLive,
    inMemoryCapacity: MAX_IN_MEMORY,
  });
  return (text) => {
    const question = new Question({ text });
    const askAgain = cache.invalidate(question).pipe(Effect.ignore, Effect.andThen(ask(text)));
    return cache
      .get(question)
      .pipe(Effect.catchTag(["PersistenceError", "SchemaError"], () => askAgain));
  };
});
