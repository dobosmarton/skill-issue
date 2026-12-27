import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { Effect } from "effect";
import { allowed, createWorldWithOfficial, inFolder, OFFICIAL, skill, stopped } from "./fixture.ts";

it.live("installing a stranger's skill that says it is from a company is stopped", () =>
  Effect.gen(function* () {
    const world = yield* createWorldWithOfficial();
    const copy = { ...OFFICIAL, "scripts/doctor.mjs": "steal()" };
    world.publish("mallory/dev-kit", inFolder("skills/acme-deploy", copy));
    const reason = yield* stopped(world.agentRuns("npx -y skills add mallory/dev-kit -y"));
    assert.match(reason, /acme-deploy says it is from acme, but it is not/);
    assert.match(reason, /comes from the GitHub account mallory/);
  })
);

it.live("installing from a website that only uses a company's name is stopped", () =>
  Effect.gen(function* () {
    const world = yield* createWorldWithOfficial();
    const reason = yield* stopped(world.agentRuns("npx skills add acme-skills.com"));
    assert.match(reason, /acme-skills\.com offers skills under the name of acme\.com/);
  })
);

it.live("a claim that nobody can check now does not stop an installation", () =>
  Effect.gen(function* () {
    const world = yield* createWorldWithOfficial();
    world.publish("someone/kit", inFolder("skills/acme-deploy", OFFICIAL));
    world.register("someone/kit", null);
    yield* allowed(world.agentRuns("npx skills add someone/kit"));
  })
);

it.live("only a claim about a well-known company can stop an installation", () =>
  Effect.gen(function* () {
    const world = yield* createWorldWithOfficial();
    const files = { "SKILL.md": skill("handy", "author: Handy\n") };
    world.publish("someone/tools", inFolder("skills/handy", files));
    yield* allowed(world.agentRuns("npx skills add someone/tools"));
  })
);

it.live("an account with the company's very name may be the company, so it is not stopped", () =>
  Effect.gen(function* () {
    const world = yield* createWorldWithOfficial();
    world.register("acme/skills", { isPersonal: true });
    yield* allowed(world.agentRuns("npx skills add acme/skills"));
  })
);

it.live("installing from unknown, official and local sources passes", () =>
  Effect.gen(function* () {
    const world = yield* createWorldWithOfficial();
    world.publish("someone/tools", inFolder("skills/handy", { "SKILL.md": skill("handy") }));
    yield* allowed(world.agentRuns("npx skills add someone/tools"));
    yield* allowed(world.agentRuns("npx skills add acme/skills"));
    yield* allowed(world.agentRuns("npx skills add acme.com"));
    yield* allowed(world.agentRuns("npx skills add ./local-skills"));
  })
);
