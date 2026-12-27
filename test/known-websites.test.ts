import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { Effect, Layer } from "effect";
import { KnownWebsites } from "../src/core/proof/known-websites.ts";
import type { Positions } from "../src/core/proof/rule.ts";
import { Unanswered } from "../src/core/proof/unanswered.ts";
import { WebsiteLists } from "../src/core/proof/website-lists.ts";

const MAJESTIC: Positions = new Map([
  ["stripe.com", 300],
  ["notion.so", 900],
  ["github.com", 10],
  ["only-one-list.com", 50],
  ["linear.app", 9_000],
]);
const TRANCO: Positions = new Map([
  ["stripe.com", 400],
  ["notion.com", 800],
  ["github.com", 20],
  ["only-one-list.com", 90_000],
  ["linear.app", 9_500],
]);

const withLists = <A>(
  use: (websites: KnownWebsites["Service"]) => Effect.Effect<A>,
  answer: Effect.Effect<readonly Positions[], Unanswered> = Effect.succeed([MAJESTIC, TRANCO])
): Effect.Effect<A> =>
  KnownWebsites.pipe(
    Effect.flatMap(use),
    Effect.provide(
      KnownWebsites.layer.pipe(Layer.provide(Layer.succeed(WebsiteLists, { find: () => answer })))
    )
  );
const imitatedBy = (host: string): Effect.Effect<string | null> =>
  withLists((websites) => websites.imitatedBy(host));

it.effect("websites: well known means high in both lists, also for a part of a website", () =>
  Effect.gen(function* () {
    const hosts = ["api.stripe.com", "only-one-list.com", "evil.example"];
    const known = yield* withLists((websites) => websites.among(hosts));
    assert.deepEqual([...known], ["api.stripe.com"]);
  })
);

it.effect("websites: without the lists, no website is well known", () =>
  Effect.gen(function* () {
    const down = Effect.fail(new Unanswered({ source: "Tranco", reason: "down" }));
    const known = yield* withLists((websites) => websites.among(["stripe.com"]), down);
    assert.equal(known.size, 0);
  })
);

it.effect("websites: a famous name with a word for skills is an imitation", () =>
  Effect.gen(function* () {
    const hosts = ["stripe-skills.com", "official-stripe.dev", "www.stripeskills.io"];
    const originals = yield* Effect.forEach(hosts, imitatedBy);
    assert.deepEqual(originals, ["stripe.com", "stripe.com", "stripe.com"]);
  })
);

it.effect("websites: the original, other names and doubtful ones are no imitation", () =>
  Effect.gen(function* () {
    const hosts = [
      "stripe.com",
      "docs.stripe.com",
      "stripe-dashboard.com",
      "my-skills.com",
      "skills.sh",
      // The lists do not agree on which website is Notion's.
      "notion-skills.com",
      // Well known, but not so famous that nobody else can mean something by the word.
      "linear-skills.com",
    ];
    const originals = yield* Effect.forEach(hosts, imitatedBy);
    assert.deepEqual(new Set(originals), new Set([null]));
  })
);
