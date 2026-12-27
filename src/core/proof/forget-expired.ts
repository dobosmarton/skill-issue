import { join } from "node:path";
import { Clock, Effect, FileSystem } from "effect";
import type { PlatformError } from "effect/PlatformError";

/** Every remembered answer ends with the time from which it no longer counts. */
const EXPIRES = /,(\d+)\]$/;
const FILES_AT_ONCE = 16;

/**
 * Deletes answers that are too old to be used. They are only replaced when somebody asks the same
 * thing again, so without this they would pile up.
 */
export const forgetExpired = Effect.fnUntraced(function* (
  dir: string
): Effect.fn.Return<void, PlatformError, FileSystem.FileSystem> {
  const fs = yield* FileSystem.FileSystem;
  const now = yield* Clock.currentTimeMillis;
  const removeIfExpired = Effect.fnUntraced(function* (file: string) {
    const [, expires] = EXPIRES.exec(yield* fs.readFileString(file)) ?? [];
    if (expires !== undefined && Number(expires) <= now) yield* fs.remove(file);
  });
  // Another check may be deleting or replacing the same file.
  yield* Effect.forEach(
    yield* fs.readDirectory(dir),
    (name) => removeIfExpired(join(dir, name)).pipe(Effect.ignore),
    { concurrency: FILES_AT_ONCE, discard: true }
  );
});
