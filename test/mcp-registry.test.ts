import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { Effect, Fiber, Layer } from "effect";
import { Persistence } from "effect/persistence";
import { TestClock } from "effect/testing";
import { McpRegistry } from "../src/core/proof/mcp-registry.ts";
import type { Entry } from "../src/core/proof/mcp-registry.ts";
import type { Unanswered } from "../src/core/proof/unanswered.ts";
import { failure, pretendInternet } from "./pretend-internet.ts";
import type { Respond } from "./pretend-internet.ts";

const findInRegistry = (respond: Respond): Effect.Effect<readonly Entry[], Unanswered> =>
  McpRegistry.pipe(
    Effect.flatMap((registry) => registry.find("notion")),
    Effect.provide(
      McpRegistry.layer.pipe(Layer.provide([pretendInternet(respond), Persistence.layerMemory]))
    )
  );

it.effect("MCP Registry: only names that were proven through a website count", () =>
  Effect.gen(function* () {
    const server = (name: string, url?: string): object => ({
      server: { name, ...(url === undefined ? {} : { repository: { url } }) },
    });
    const servers = [
      server("com.notion/mcp", "https://github.com/makeNotion/notion-mcp-server"),
      server("io.github.somebody/notion", "https://github.com/somebody/notion"),
      server("com.example/notion"),
      server("com.example/other", "https://gitlab.com/example/other"),
    ];
    assert.deepEqual(yield* findInRegistry(() => Response.json({ servers })), [
      { name: "com.notion/mcp", account: "makenotion" },
    ]);
    assert.deepEqual(yield* findInRegistry(() => Response.json({ servers: null })), []);
    const strange = findInRegistry(() => Response.json({ error: "busy" }));
    assert.equal((yield* Effect.flip(strange))._tag, "Unanswered");
  })
);

it.effect("MCP Registry: a lost connection is tried once more", () =>
  Effect.gen(function* () {
    let visits = 0;
    const finding = yield* findInRegistry(() => {
      visits += 1;
      return visits === 1 ? failure("ECONNRESET") : Response.json({ servers: null });
    }).pipe(Effect.forkChild);
    yield* TestClock.adjust("1 second");
    assert.deepEqual(yield* Fiber.join(finding), []);
    assert.equal(visits, 2);
  })
);
