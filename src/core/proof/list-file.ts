import { randomUUID } from "node:crypto";
import { promisify } from "node:util";
import { gunzip, gzip } from "node:zlib";
import { Effect, FileSystem } from "effect";
import type { PlatformError } from "effect/PlatformError";
import { toError } from "./node-error.ts";

/** Websites, the best known first. In a file, there is one per line, and the file is compressed. */
export type List = readonly string[];

const unzip = promisify(gunzip);
const zip = promisify(gzip);

export const readList = Effect.fnUntraced(function* (
  file: string
): Effect.fn.Return<List, PlatformError | Error, FileSystem.FileSystem> {
  const fs = yield* FileSystem.FileSystem;
  const bytes = yield* fs.readFile(file);
  const text = yield* Effect.tryPromise({ try: () => unzip(bytes), catch: toError });
  return text.toString("latin1").trimEnd().split("\n");
});

/** Written next to the final file and renamed, so that no other check reads half a list. */
export const saveList = Effect.fnUntraced(function* (
  file: string,
  websites: List
): Effect.fn.Return<void, PlatformError | Error, FileSystem.FileSystem> {
  const fs = yield* FileSystem.FileSystem;
  const bytes = yield* Effect.tryPromise({ try: () => zip(websites.join("\n")), catch: toError });
  const temporary = `${file}.${randomUUID()}`;
  yield* fs.writeFile(temporary, bytes);
  yield* fs.rename(temporary, file);
});
