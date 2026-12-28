import { join } from "node:path";
import { Effect, FileSystem, Option, Schema } from "effect";
import type { Scope } from "effect";
import { HttpClient } from "effect/http";
import type { Persistence } from "effect/persistence";
import type { PlatformError } from "effect/PlatformError";
import { readList, saveList } from "./list-file.ts";
import type { List } from "./list-file.ts";
import { toError } from "./node-error.ts";
import { remembered } from "./remembered.ts";
import { Unanswered, unansweredBy } from "./unanswered.ts";
import { firstFileInZip } from "./zip.ts";

const SOURCE = "Tranco";
const ADDRESS = "https://tranco-list.eu/top-1m.csv.zip";
const DOWNLOAD_TIMEOUT = "30 seconds";
const DOWNLOAD_EVERY = "30 days";
/** A shorter list is a broken download. */
const MIN_LENGTH = 500_000;

/** The archive holds lines such as "1,google.com", from 1 up without gaps. */
const download = Effect.gen(function* () {
  const client = (yield* HttpClient.HttpClient).pipe(HttpClient.filterStatusOk);
  const response = yield* client.get(ADDRESS);
  const archive = Buffer.from(yield* response.arrayBuffer);
  const csv = yield* Effect.tryPromise({ try: () => firstFileInZip(archive), catch: toError });
  return csv
    .toString("latin1")
    .replace(/^\d+,|\r$/gm, "")
    .split("\n");
}).pipe(Effect.timeout(DOWNLOAD_TIMEOUT), Effect.mapError(unansweredBy(SOURCE)));

/** Saves the current list in this file. */
export const downloadTranco = Effect.fnUntraced(function* (file: string) {
  const websites = yield* download;
  if (websites.length < MIN_LENGTH) {
    return yield* new Unanswered({ source: SOURCE, reason: "the list is not complete" });
  }
  yield* saveList(file, websites).pipe(Effect.mapError(unansweredBy(SOURCE)));
});

export const readTranco = (file: string): Effect.Effect<List, Unanswered, FileSystem.FileSystem> =>
  readList(file).pipe(Effect.mapError(unansweredBy(SOURCE)));

/**
 * Keeps the Tranco list in this folder, and downloads it again once a month. An older list is
 * better than none, so a failed download only matters when there is none.
 */
export const keepTranco = Effect.fnUntraced(function* (
  dir: string
): Effect.fn.Return<
  Effect.Effect<List, Unanswered>,
  PlatformError,
  FileSystem.FileSystem | HttpClient.HttpClient | Persistence.Persistence | Scope.Scope
> {
  const services = yield* Effect.context<FileSystem.FileSystem | HttpClient.HttpClient>();
  yield* (yield* FileSystem.FileSystem).makeDirectory(dir, { recursive: true });
  const file = join(dir, "tranco.txt.gz");
  const read = readTranco(file).pipe(Effect.provideContext(services));
  const refresh = downloadTranco(file).pipe(Effect.provideContext(services));
  const refreshMonthly = yield* remembered(SOURCE, Schema.Void, () => refresh, DOWNLOAD_EVERY);
  return Effect.gen(function* () {
    const refreshed = yield* Effect.result(refreshMonthly(ADDRESS));
    const saved = yield* Effect.option(read);
    if (Option.isSome(saved)) return saved.value;
    yield* Effect.fromResult(refreshed);
    // It was downloaded this month, but somebody deleted the file since.
    yield* refresh;
    return yield* read;
  });
});
