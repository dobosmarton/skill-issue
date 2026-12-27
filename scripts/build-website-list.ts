/**
 * Refreshes data/majestic.txt.gz: the best-known websites, one per line, from the Majestic Million
 * (https://majestic.com/reports/majestic-million, CC BY 3.0). The full list would be five times as
 * large, and stops no more of the attacks in test/data.
 */
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import * as NodeRuntime from "@effect/platform-node/NodeRuntime";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { Console, Effect, FileSystem, Stream } from "effect";
import { FetchHttpClient, HttpClient } from "effect/http";
import { Unanswered } from "../src/core/proof/unanswered.ts";

const SOURCE = "https://downloads.majestic.com/majestic_million.csv";
const TARGET = join(import.meta.dirname, "..", "data", "majestic.txt.gz");
const LENGTH = 200_000;
const DOMAIN_COLUMN = 2;

const program = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const client = (yield* HttpClient.HttpClient).pipe(HttpClient.filterStatusOk);
  const response = yield* client.get(SOURCE);
  const websites = yield* response.stream.pipe(
    Stream.decodeText(),
    Stream.splitLines,
    // The first line names the columns.
    Stream.drop(1),
    Stream.take(LENGTH),
    Stream.map((line) => line.split(",")[DOMAIN_COLUMN] ?? ""),
    Stream.runCollect
  );
  if (websites.length < LENGTH || websites.includes("")) {
    return yield* new Unanswered({ source: "Majestic", reason: "the list is not complete" });
  }
  const bytes = gzipSync(websites.join("\n"), { level: 9 });
  yield* fs.writeFile(TARGET, bytes);
  yield* Console.log(`${websites.length} websites, ${Math.round(bytes.length / 1_000)} kB`);
});

NodeRuntime.runMain(
  program.pipe(Effect.provide(FetchHttpClient.layer), Effect.provide(NodeServices.layer))
);
