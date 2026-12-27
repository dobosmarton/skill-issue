import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { Effect, Layer } from "effect";
import { Persistence } from "effect/persistence";
import type { Unanswered } from "../src/core/proof/unanswered.ts";
import { SkillDirectory } from "../src/core/skill-directory.ts";
import type { Listing } from "../src/core/skill-directory.ts";
import { pretendInternet } from "./pretend-internet.ts";
import type { Respond } from "./pretend-internet.ts";

const findIn = (respond: Respond): Effect.Effect<readonly Listing[], Unanswered> =>
  SkillDirectory.pipe(
    Effect.flatMap((directory) => directory.find("PDF")),
    Effect.provide(
      SkillDirectory.layer.pipe(Layer.provide([pretendInternet(respond), Persistence.layerMemory]))
    )
  );

it.effect("directory: only skills with exactly this name count, the most installed first", () =>
  Effect.gen(function* () {
    const skills = [
      { source: "someone/kit", name: "pdf", installs: 5 },
      { source: "someone/kit", name: "pdf-tools", installs: 900 },
      { source: "acme/skills", name: "pdf", installs: 70 },
      { source: "../orgs/acme", name: "pdf", installs: 80 },
    ];
    const found = yield* findIn(() => Response.json({ skills }));
    assert.deepEqual(
      found.map(({ repo }) => repo),
      ["acme/skills", "someone/kit"]
    );
  })
);

it.effect("directory: a strange answer is no answer", () =>
  Effect.gen(function* () {
    const problem = yield* Effect.flip(findIn(() => Response.json({ error: "busy" })));
    assert.deepEqual([problem._tag, problem.source], ["Unanswered", "skills.sh"]);
  })
);
