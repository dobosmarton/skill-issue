import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { it } from "@effect/vitest";
import { Effect, Layer, Schema } from "effect";
import { KeyValueStore, Persistence } from "effect/persistence";
import { TestClock } from "effect/testing";
import { forgetExpired } from "../src/core/proof/forget-expired.ts";
import { remembered } from "../src/core/proof/remembered.ts";
import { Unanswered } from "../src/core/proof/unanswered.ts";

const newFolder = (): string => mkdtempSync(join(tmpdir(), "skill-issue-memory-"));

/** Asks the way a new process does: only the files in the folder are left from before. */
const askIn = (
  folder: string,
  ask: (question: string) => Effect.Effect<string, Unanswered>
): Effect.Effect<string, Unanswered> =>
  remembered("test", Schema.String, ask).pipe(
    Effect.flatMap((asking) => asking("a question")),
    Effect.scoped,
    Effect.provide(
      Persistence.layerKvs.pipe(
        Layer.provide(KeyValueStore.layerFileSystem(folder)),
        Layer.provide(NodeServices.layer),
        Layer.orDie
      )
    )
  );

it.effect("memory: an answer lasts a week, a failure ten minutes", () =>
  Effect.gen(function* () {
    const folder = newFolder();
    let asked = 0;
    const answers = Effect.sync(() => `answer ${(asked += 1)}`);
    const fails = Effect.suspend(() => {
      asked += 1;
      return Effect.fail(new Unanswered({ source: "test", reason: "down" }));
    });
    yield* Effect.flip(askIn(folder, () => fails));
    yield* TestClock.adjust("9 minutes");
    yield* Effect.flip(askIn(folder, () => answers));
    assert.equal(asked, 1);
    yield* TestClock.adjust("2 minutes");
    assert.equal(yield* askIn(folder, () => answers), "answer 2");
    yield* TestClock.adjust("6 days");
    assert.equal(yield* askIn(folder, () => answers), "answer 2");
    yield* TestClock.adjust("2 days");
    assert.equal(yield* askIn(folder, () => answers), "answer 3");
  })
);

it.effect("memory: a damaged file is replaced", () =>
  Effect.gen(function* () {
    const folder = newFolder();
    let asked = 0;
    const answers = Effect.sync(() => `answer ${(asked += 1)}`);
    yield* askIn(folder, () => answers);
    readdirSync(folder).forEach((name) => writeFileSync(join(folder, name), '["half'));
    assert.equal(yield* askIn(folder, () => answers), "answer 2");
    assert.equal(yield* askIn(folder, () => answers), "answer 3");
    assert.equal(yield* askIn(folder, () => answers), "answer 3");
  })
);

it.effect("memory: answers are only deleted when they no longer count", () =>
  Effect.gen(function* () {
    const folder = newFolder();
    writeFileSync(join(folder, "not-an-answer"), "something else");
    yield* askIn(folder, () => Effect.succeed("answer"));
    const cleanUp = forgetExpired(folder).pipe(Effect.provide(NodeServices.layer));
    yield* TestClock.adjust("6 days");
    yield* cleanUp;
    assert.equal(readdirSync(folder).length, 2);
    yield* TestClock.adjust("2 days");
    yield* cleanUp;
    assert.deepEqual(readdirSync(folder), ["not-an-answer"]);
  })
);
