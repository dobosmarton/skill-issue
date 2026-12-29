import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { Duration, Effect, Layer, Redacted } from "effect";
import type { Scope } from "effect";
import { Persistence } from "effect/persistence";
import { upstash } from "../src/web/vercel/upstash.ts";
import { bodyOf, pretendInternet } from "./pretend-internet.ts";
import type { Respond } from "./pretend-internet.ts";

const URL_OF_DATABASE = "https://some-name.upstash.io";
const WEEK = Duration.days(7);

/** Asks a pretend database the way the website does. */
const openStore = (
  respond: Respond
): Effect.Effect<Persistence.BackingPersistenceStore, never, Scope.Scope> =>
  Persistence.BackingPersistence.pipe(
    Effect.flatMap((storage) => storage.make("reports")),
    Effect.provide(
      Persistence.layerBackingRedis.pipe(
        Layer.provide(upstash({ url: URL_OF_DATABASE, token: Redacted.make("secret") })),
        Layer.provide(pretendInternet(respond))
      )
    )
  );

it.effect("upstash: a command is sent as a list, with the token and how long to keep it", () =>
  Effect.gen(function* () {
    const sent: unknown[] = [];
    const store = yield* openStore((request, url) => {
      sent.push([url.href, request.headers["authorization"], JSON.parse(bodyOf(request))]);
      return Response.json({ result: "OK" });
    });
    yield* store.set("a", { b: 'c "d" é' }, WEEK);
    const command = [
      "SET",
      "reports:a",
      '{"b":"c \\"d\\" é"}',
      "PX",
      String(Duration.toMillis(WEEK)),
    ];
    assert.deepEqual(sent, [[`${URL_OF_DATABASE}/`, "Bearer secret", command]]);
  })
);

it.effect("upstash: what was stored is read again, and nothing when there is none", () =>
  Effect.gen(function* () {
    const store = yield* openStore((request) =>
      Response.json({ result: bodyOf(request).includes("known") ? '{"b":"c"}' : null })
    );
    assert.deepEqual(yield* store.get("known"), { b: "c" });
    assert.equal(yield* store.get("new"), undefined);
  })
);

it.effect.each([
  { problem: "a wrong token", answer: Response.json({ error: "WRONGPASS" }, { status: 401 }) },
  { problem: "an answer without a result", answer: Response.json({ error: "ERR" }) },
  { problem: "an answer that is not JSON", answer: new Response("<html>") },
  { problem: "no connection", answer: new Error("offline") },
])("upstash: $problem is a problem with the storage", ({ answer }) =>
  Effect.gen(function* () {
    const store = yield* openStore(() => answer);
    const { _tag } = yield* store.set("a", {}, WEEK).pipe(Effect.flip);
    assert.equal(_tag, "PersistenceError");
  })
);
