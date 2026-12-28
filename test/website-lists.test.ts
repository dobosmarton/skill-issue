import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { deflateRawSync, gunzipSync, gzipSync } from "node:zlib";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { it } from "@effect/vitest";
import { Effect, Layer } from "effect";
import { KeyValueStore, Persistence } from "effect/persistence";
import { TestClock } from "effect/testing";
import type { Positions } from "../src/core/proof/rule.ts";
import type { Unanswered } from "../src/core/proof/unanswered.ts";
import { WebsiteLists } from "../src/core/proof/website-lists.ts";
import { failure, pretendInternet } from "./pretend-internet.ts";
import type { Respond } from "./pretend-internet.ts";

const newFolder = (): string => mkdtempSync(join(tmpdir(), "skill-issue-lists-"));

/** A zip archive with one file, the way Tranco sends its list. */
const zipOf = (text: string): Buffer => {
  const data = deflateRawSync(text);
  const name = Buffer.from("top-1m.csv");
  const header = Buffer.alloc(30);
  header.write("PK\x03\x04", "latin1");
  header.writeUInt16LE(name.length, 26);
  const entry = Buffer.alloc(46);
  entry.write("PK\x01\x02", "latin1");
  entry.writeUInt32LE(data.length, 20);
  const end = Buffer.alloc(22);
  end.write("PK\x05\x06", "latin1");
  end.writeUInt32LE(header.length + name.length + data.length, 16);
  return Buffer.concat([header, name, data, entry, end]);
};

const FILLER = Array.from({ length: 500_000 }, (_, index) => `site${index}.example`);
const trancoWith = (first: string): Buffer =>
  zipOf([first, ...FILLER].map((website, index) => `${index + 1},${website}`).join("\r\n"));

const findStripe = (
  folder: string,
  respond: Respond,
  files: Readonly<{ trancoFile?: string }> = {}
): Effect.Effect<readonly Positions[], Unanswered> => {
  const majesticFile = join(folder, "majestic.txt.gz");
  writeFileSync(majesticFile, gzipSync("google.com\nstripe.com\nget-stripe.com\nfly.io\n"));
  const answers = KeyValueStore.layerFileSystem(join(folder, "answers"));
  const outside = Layer.mergeAll(pretendInternet(respond), Persistence.layerKvs).pipe(
    Layer.provide(answers),
    Layer.provideMerge(NodeServices.layer)
  );
  return WebsiteLists.pipe(
    Effect.flatMap((lists) =>
      lists.find({ labels: new Set(["stripe", "getstripe"]), whole: new Set(["flyio"]) })
    ),
    Effect.provide(
      WebsiteLists.layer({ majesticFile, dir: join(folder, "lists"), ...files }).pipe(
        Layer.provide(outside),
        Layer.orDie
      )
    )
  );
};

it("lists: the one that comes with the tool is complete", () => {
  const file = join(import.meta.dirname, "..", "data", "majestic.txt.gz");
  const websites = gunzipSync(readFileSync(file)).toString("utf8").split("\n");
  assert.equal(websites.length, 200_000);
  assert.deepEqual(
    websites.filter((website) => !/^[^\s,"/]+\.[^\s,"/]+$/.test(website)),
    []
  );
});

it.effect("lists: both are searched for every way to write the name", () =>
  Effect.gen(function* () {
    const archive = trancoWith("stripe.com");
    const positions = yield* findStripe(newFolder(), () => new Response(new Uint8Array(archive)));
    assert.deepEqual(
      positions.map((one) => Object.fromEntries(one)),
      [{ "stripe.com": 2, "get-stripe.com": 3, "fly.io": 4 }, { "stripe.com": 1 }]
    );
  })
);

it.effect("lists: Tranco is downloaded once a month, and an old list is better than none", () =>
  Effect.gen(function* () {
    const folder = newFolder();
    const archive = trancoWith("stripe.com");
    let downloads = 0;
    const online: Respond = () => {
      downloads += 1;
      return new Response(new Uint8Array(archive));
    };
    const offline: Respond = () => {
      downloads += 1;
      return failure("ECONNRESET");
    };
    assert.equal((yield* Effect.flip(findStripe(folder, offline))).source, "Tranco");
    yield* TestClock.adjust("11 minutes");
    yield* findStripe(folder, online);
    yield* TestClock.adjust("29 days");
    yield* findStripe(folder, online);
    assert.equal(downloads, 2);
    yield* TestClock.adjust("2 days");
    const [, tranco] = yield* findStripe(folder, offline);
    assert.equal(tranco?.get("stripe.com"), 1);
    assert.equal(downloads, 3);
  })
);

it.effect("lists: a Tranco list that comes with the tool is not downloaded", () =>
  Effect.gen(function* () {
    const folder = newFolder();
    const trancoFile = join(folder, "tranco.txt.gz");
    writeFileSync(trancoFile, gzipSync("google.com\nstripe.dev\n"));
    const offline: Respond = () => assert.fail("nothing should be downloaded");
    const [, tranco] = yield* findStripe(folder, offline, { trancoFile });
    assert.equal(tranco?.get("stripe.dev"), 2);
  })
);

it.effect("lists: a download that is cut off or is not a list counts as none", () =>
  Effect.gen(function* () {
    const short = zipOf("1,stripe.com\r\n2,google.com");
    const cut = trancoWith("stripe.com").subarray(0, 1_000);
    const errors = yield* Effect.forEach([short, cut, Buffer.from("<html>")], (body) =>
      Effect.flip(findStripe(newFolder(), () => new Response(new Uint8Array(body))))
    );
    assert.deepEqual(
      errors.map(({ reason }) => reason),
      ["the list is not complete", "this is not a zip archive", "this is not a zip archive"]
    );
  })
);
