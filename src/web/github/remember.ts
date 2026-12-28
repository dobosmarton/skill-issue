import { Cache, Effect, Exit } from "effect";
import type { FromRepository } from "../../core/errors.ts";

/**
 * Asks everything only once, for what can never change. A failure is not remembered, because the
 * next try may succeed.
 */
export const rememberAnswers = <About, A>(
  capacity: number,
  ask: (about: About) => FromRepository<A>
): Effect.Effect<(about: About) => FromRepository<A>> =>
  Cache.makeWith(ask, {
    capacity,
    timeToLive: (answer) => (Exit.isSuccess(answer) ? "Infinity" : 0),
  }).pipe(Effect.map((answers) => (about) => Cache.get(answers, about)));
