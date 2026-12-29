import { createHash } from "node:crypto";
import { Effect, FileSystem } from "effect";
import type { PlatformError } from "effect/PlatformError";

/** Changes with every change of the code, because the build puts all of it into this one file. */
export const codeVersion: Effect.Effect<string, PlatformError, FileSystem.FileSystem> =
  FileSystem.FileSystem.pipe(
    Effect.flatMap((fs) => fs.readFile(import.meta.filename)),
    Effect.map((code) => createHash("sha256").update(code).digest("hex"))
  );
