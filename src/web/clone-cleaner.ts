import { join } from "node:path";
import { Array as Arr, Effect, FileSystem, Layer, Option, Schedule } from "effect";
import type { PlatformError } from "effect/PlatformError";

type Entry = Readonly<{ path: string; usedAt: number; size: number }>;
type Reading<A> = Effect.fn.Return<A, PlatformError, FileSystem.FileSystem>;

const INTERVAL = "1 minute";

const measure = Effect.fnUntraced(function* (path: string): Reading<Entry> {
  const fs = yield* FileSystem.FileSystem;
  const files = yield* fs.readDirectory(path, { recursive: true });
  // Git replaces its files all the time, so one may be gone by now.
  const sizes = yield* Effect.forEach(files, (file) =>
    fs.stat(join(path, file)).pipe(
      Effect.map((info) => Number(info.size)),
      Effect.orElseSucceed(() => 0)
    )
  );
  const { mtime } = yield* fs.stat(path);
  const usedAt = Option.match(mtime, { onNone: () => 0, onSome: (time) => time.getTime() });
  return { path, usedAt, size: sizes.reduce((total, size) => total + size, 0) };
});

/** Deletes the clones that were used longest ago, until the rest fits. */
export const cleanClones = Effect.fnUntraced(function* (
  dir: string,
  maxBytes: number
): Reading<void> {
  const fs = yield* FileSystem.FileSystem;
  const names = yield* fs.readDirectory(dir);
  const measured = yield* Effect.forEach(names, (name) =>
    measure(join(dir, name)).pipe(Effect.option)
  );
  const newestFirst = Arr.getSomes(measured).toSorted((a, b) => b.usedAt - a.usedAt);
  const [, surplus] = Arr.mapAccum(newestFirst, 0, (used, { path, size }) => [
    used + size,
    used >= maxBytes ? [path] : [],
  ]);
  yield* Effect.forEach(surplus.flat(), (path) =>
    fs.remove(path, { recursive: true, force: true })
  );
});

/** Keeps the disk from filling up, because visitors decide which repositories are downloaded. */
export const cloneCleaner = (
  dir: string,
  maxBytes: number
): Layer.Layer<never, never, FileSystem.FileSystem> =>
  Layer.effectDiscard(
    cleanClones(dir, maxBytes).pipe(
      Effect.catchCause((cause) => Effect.logWarning("Could not clean up clones", cause)),
      Effect.repeat(Schedule.spaced(INTERVAL)),
      Effect.forkScoped
    )
  );
