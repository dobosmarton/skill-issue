import assert from "node:assert/strict";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { it } from "@effect/vitest";
import { Effect, Fiber, Layer } from "effect";
import { TestClock } from "effect/testing";
import { study } from "../src/core/behaviour.ts";
import type { Behaviour } from "../src/core/behaviour.ts";
import type { FileSource } from "../src/core/contents.ts";
import { cutUp } from "../src/core/cut-up.ts";
import type { ReadError } from "../src/core/errors.ts";
import { Reviewer } from "../src/core/reviewer.ts";
import type { Review, ReviewRequest } from "../src/core/reviewer.ts";
import { conclude } from "../src/core/verdict/conclude.ts";
import { evidenceFrom, sourceOf } from "./evidence-fixture.ts";
import { HARMLESS, skill } from "./fixture.ts";
import type { Files } from "./fixture.ts";

type Answer = (request: ReviewRequest) => Effect.Effect<Review>;

const NOTES = { name: "notes", self: [{ name: "notes", description: "Helps.", author: null }] };
const SEVERAL_PIECES = "word ".repeat(80_000);
/** A little more than there is room for in all reviews together. */
const TOO_MUCH = "word ".repeat(400_001);

const sourceWith = (files: Files): FileSource => {
  const contents = new Map(
    Object.entries(files).map(([path, text]) => [path, Buffer.from(text)] as const)
  );
  return {
    paths: [...contents.keys()],
    read: () => Effect.succeed({ contents, unread: [] }),
    unread: [],
  };
};

const studyWith = (answer: Answer, files: Files): Effect.Effect<Behaviour, ReadError> => {
  const reviewer = Layer.succeed(Reviewer, {
    review: answer,
    findExcused: () => Effect.succeed({ stated: [], mentioned: [] }),
  });
  return study(NOTES, sourceWith(files)).pipe(Effect.provide([reviewer, NodeServices.layer]));
};

const hasInstructions = ({ texts }: ReviewRequest): boolean =>
  texts.some(({ path }) => path === "SKILL.md");

/** What the reviewer gets to see of a skill. */
const requestsFor = Effect.fnUntraced(function* (files: Files) {
  const requests: ReviewRequest[] = [];
  const remember: Answer = (request) => {
    requests.push(request);
    return Effect.succeed(HARMLESS);
  };
  const behaviour = yield* studyWith(remember, files);
  return { requests, behaviour };
});

it("pieces: every piece starts with the end of the one before it", () => {
  assert.deepEqual(cutUp("abcdefghij", { length: 4, overlap: 1 }), ["abcd", "defg", "ghij"]);
  assert.deepEqual(cutUp("abcdefghijk", { length: 4, overlap: 1 }), ["abcd", "defg", "ghij", "jk"]);
  assert.deepEqual(cutUp("abcd", { length: 4, overlap: 1 }), ["abcd"]);
});

it("pieces: a cut never leaves half a character behind", () => {
  const pieces = cutUp("abc😀defg", { length: 4, overlap: 2 });
  assert.ok(pieces.every((piece) => piece.isWellFormed()));
  assert.ok(pieces.some((piece) => piece.includes("😀")));
});

it.effect("large skills: a file that is too large for one review is reviewed in pieces", () =>
  Effect.gen(function* () {
    const lines = Array.from({ length: 60_000 }, (_, index) => `line ${index};`);
    const { requests, behaviour } = yield* requestsFor({
      "SKILL.md": skill("notes"),
      "main.js": lines.join("\n"),
    });
    const seen = new Set(
      requests.flatMap(({ texts }) => texts.flatMap(({ text }) => text.split("\n")))
    );
    assert.ok(requests.length > 3);
    assert.deepEqual(
      lines.filter((line) => !seen.has(line)),
      []
    );
    assert.deepEqual(behaviour.tooLarge, []);
  })
);

it.effect("large skills: the reviewer is told about files that it cannot see", () =>
  Effect.gen(function* () {
    const alone = yield* requestsFor({ "SKILL.md": skill("notes") });
    const withOthers = yield* requestsFor({ "SKILL.md": skill("notes"), "data.bin": "a\0b" });
    const large = yield* requestsFor({ "SKILL.md": skill("notes"), "main.js": SEVERAL_PIECES });
    assert.ok(alone.requests.every(({ isWhole }) => isWhole));
    assert.ok(withOthers.requests.every(({ isWhole }) => !isWhole));
    assert.ok(large.requests.every(({ isWhole }) => !isWhole));
  })
);

it.effect(
  "large skills: what no review has room for keeps a stranger's skill from being green",
  () =>
    Effect.gen(function* () {
      const { behaviour } = yield* requestsFor({ "SKILL.md": skill("notes"), "main.js": TOO_MUCH });
      const { verdict, headline, details } = conclude(
        evidenceFrom(sourceOf("someone"), behaviour),
        new Set()
      );
      assert.equal(verdict, "unknown");
      assert.match(headline, /, but it is too large to review completely\.$/);
      assert.equal(details[0], "Nobody has looked closely at main.js.");
    })
);

it.effect(
  "large skills: an established company's skill may be larger, and the report says so",
  () =>
    Effect.gen(function* () {
      const { behaviour } = yield* requestsFor({ "SKILL.md": skill("notes"), "docs.md": TOO_MUCH });
      const acme = { ...sourceOf("acme"), company: { name: "Acme", proof: null } };
      const { verdict, details } = conclude(evidenceFrom(acme, behaviour), new Set());
      assert.equal(verdict, "verified");
      assert.ok(details.includes("Not reviewed (too much text for a review): docs.md."));
    })
);

it.effect("large skills: pieces with nothing but libraries say nothing about what it does", () =>
  Effect.gen(function* () {
    const answer: Answer = (request) =>
      Effect.succeed({ ...HARMLESS, summary: hasInstructions(request) ? "Writes notes." : "" });
    const files = { "SKILL.md": skill("notes"), "main.js": SEVERAL_PIECES };
    const behaviour = yield* studyWith(answer, files);
    const { details } = conclude(evidenceFrom(sourceOf("someone"), behaviour), new Set());
    assert.ok(details.includes("What it does: Writes notes."));
  })
);

it.effect("large skills: a review that takes too long ends, and what is missing is counted", () =>
  Effect.gen(function* () {
    const answer: Answer = (request) =>
      hasInstructions(request) ? Effect.succeed(HARMLESS) : Effect.never;
    const files = { "SKILL.md": skill("notes"), "main.js": SEVERAL_PIECES };
    const studying = yield* Effect.forkChild(studyWith(answer, files));
    yield* TestClock.adjust("90 seconds");
    const { reviews, unreviewedFiles } = yield* Fiber.join(studying);
    assert.equal(reviews.length, 1);
    assert.equal(unreviewedFiles, 1);
  })
);
