import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, utimesSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { it } from "@effect/vitest";
import { Context, Effect, Layer } from "effect";
import type { Scope } from "effect";
import { HttpServer } from "effect/http";
import { Checks } from "../src/web/checks.ts";
import { cleanClones } from "../src/web/clone-cleaner.ts";
import { website } from "../src/web/server.ts";
import { toVisitor } from "../src/web/visitor-limits.ts";
import { createWorld, writeFiles } from "./fixture.ts";
import { limiter } from "./website-fixture.ts";

const FINDS_ALLOWED = 40;

type Get = (path: string, forwardedFor?: string) => Effect.Effect<Response>;

/** Starts the real server, on a free port. */
const startServer = Effect.gen(function* (): Effect.fn.Return<Get, Error, Scope.Scope> {
  const pageDir = mkdtempSync(join(tmpdir(), "skill-issue-page-"));
  writeFiles(pageDir, { "index.html": "<h1>Page</h1>" });
  const context = yield* Layer.build(
    website({ host: "127.0.0.1", port: 0 }, pageDir).pipe(
      Layer.provide(Checks.layer),
      Layer.provide(createWorld().services),
      Layer.provide(limiter)
    )
  );
  const address = HttpServer.formatAddress(Context.get(context, HttpServer.HttpServer).address);
  return (path, forwardedFor = "") =>
    Effect.promise(() =>
      fetch(`${address}${path}`, { headers: { "x-forwarded-for": forwardedFor } })
    );
});

it.live("the page is served with a policy that keeps other sites out", () =>
  Effect.gen(function* () {
    const get = yield* startServer;
    const response = yield* get("/");
    assert.equal(yield* Effect.promise(() => response.text()), "<h1>Page</h1>");
    const policy = response.headers.get("content-security-policy") ?? "";
    assert.match(policy, /default-src 'none'.*frame-ancestors 'none'/);
    assert.equal((yield* get("/api/health")).status, 204);
  })
);

it.live("one visitor cannot ask without limit, whatever addresses they make up", () =>
  Effect.gen(function* () {
    const get = yield* startServer;
    const ask = (from: string): Effect.Effect<number> =>
      get("/api/find?link=no%20link", from).pipe(Effect.map(({ status }) => status));
    const statuses = yield* Effect.forEach(Array.from({ length: FINDS_ALLOWED }), (_, index) =>
      ask(`198.51.100.${index}, 203.0.113.7`)
    );
    assert.deepEqual(new Set(statuses), new Set([422]));
    assert.equal(yield* ask("198.51.100.99, 203.0.113.7"), 429);
    assert.equal(yield* ask("203.0.113.8"), 422);
  })
);

it("one home network counts as one visitor", () => {
  assert.equal(toVisitor("2001:db8:1:2:aaaa::1"), toVisitor("2001:db8:1:2:bbbb::9"));
  assert.notEqual(toVisitor("2001:db8:1:2::1"), toVisitor("2001:db8:1:3::1"));
  assert.equal(toVisitor("203.0.113.7"), "203.0.113.7");
});

it.live("the clones that were used longest ago are deleted when they take too much space", () =>
  Effect.gen(function* () {
    const dir = mkdtempSync(join(tmpdir(), "skill-issue-clones-"));
    ["old", "middle", "new"].forEach((name, age) => {
      writeFiles(join(dir, name), { "objects/pack": "x".repeat(1_000) });
      utimesSync(join(dir, name), age + 1, age + 1);
    });
    yield* cleanClones(dir, 1_500);
    assert.deepEqual(readdirSync(dir).toSorted(), ["middle", "new"]);
  }).pipe(Effect.provide(NodeServices.layer))
);
