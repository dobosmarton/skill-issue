import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "@effect/vitest";
import { Context, Effect, Layer } from "effect";
import { HttpServer } from "effect/http";
import { website } from "../src/web/server.ts";
import { toVisitor } from "../src/web/visitor-limits.ts";
import { createWorld, writeFiles } from "./fixture.ts";
import { servicesIn } from "./website-fixture.ts";

it.live("the page is served with a policy that keeps other sites out", () =>
  Effect.gen(function* () {
    const pageDir = mkdtempSync(join(tmpdir(), "skill-issue-page-"));
    writeFiles(pageDir, { "index.html": "<h1>Page</h1>" });
    const anyFreePort = 0;
    const context = yield* Layer.build(
      website(anyFreePort, pageDir).pipe(Layer.provide(servicesIn(createWorld())))
    );
    const address = HttpServer.formatAddress(Context.get(context, HttpServer.HttpServer).address);
    const get = (path: string): Effect.Effect<Response> =>
      Effect.promise(() => fetch(`${address}${path}`));

    const response = yield* get("/");
    assert.equal(yield* Effect.promise(() => response.text()), "<h1>Page</h1>");
    const policy = response.headers.get("content-security-policy") ?? "";
    assert.match(policy, /default-src 'none'.*frame-ancestors 'none'/);
    assert.equal((yield* get("/api/health")).status, 204);
    const guide = yield* get("/auth.md");
    const text = yield* Effect.promise(() => guide.text());
    assert.ok(text.includes(`MCP server: ${address}/mcp`));
  })
);

it("one home network counts as one visitor", () => {
  assert.equal(toVisitor("2001:db8:1:2:aaaa::1"), toVisitor("2001:db8:1:2:bbbb::9"));
  assert.notEqual(toVisitor("2001:db8:1:2::1"), toVisitor("2001:db8:1:3::1"));
  assert.equal(toVisitor("203.0.113.7"), "203.0.113.7");
});
