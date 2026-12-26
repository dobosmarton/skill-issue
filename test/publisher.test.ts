import assert from "node:assert/strict";
import { mkdirSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { it } from "@effect/vitest";
import { Effect } from "effect";
import {
  allowed,
  createReadyWorld,
  createWorldWithOfficial,
  OFFICIAL,
  OFFICIAL_INDEX,
  publishOfficial,
  skill,
  stopped,
} from "./fixture.ts";
import type { Files } from "./fixture.ts";

const VERSION_2: Files = {
  "SKILL.md": skill("acme-deploy", "", "v2"),
  "scripts/run.sh": "echo v2\n",
};
const WITH_PACKAGE: Files = { ...OFFICIAL, "package.json": '{"dependencies":{"x":"1"}}' };
const PACKAGES: Files = { "node_modules/x/index.js": "1" };

it.live("the company's own skill runs without questions, even if files were left out", () =>
  Effect.gen(function* () {
    const world = yield* createWorldWithOfficial;
    const { "metadata.json": _leftOut, ...installed } = OFFICIAL;
    world.install("acme-deploy", installed, "acme/skills");
    yield* allowed(world.agentUses("acme-deploy"));
    yield* allowed(world.type("acme-deploy"));
  })
);

it.live("an older published version still counts as the company's own", () =>
  Effect.gen(function* () {
    const world = yield* createWorldWithOfficial;
    publishOfficial(world, VERSION_2);
    world.install("acme-deploy", OFFICIAL, "acme/skills");
    yield* allowed(world.agentUses("acme-deploy"));
  })
);

it.live("files taken from two different versions do not count as a published version", () =>
  Effect.gen(function* () {
    const world = yield* createWorldWithOfficial;
    publishOfficial(world, VERSION_2);
    const mixed = { ...VERSION_2, "scripts/run.sh": "echo deploy\n" };
    world.install("acme-deploy", mixed, "acme/skills");
    assert.match(yield* stopped(world.agentUses("acme-deploy")), /files are different/);
  })
);

it.live("links inside a skill compare equal to the way git stores them", () =>
  Effect.gen(function* () {
    const world = yield* createReadyWorld(OFFICIAL_INDEX);
    const published = join(world.root, "github/acme/skills/skills/acme-deploy");
    mkdirSync(published, { recursive: true });
    symlinkSync("SKILL.md", join(published, "AGENTS.md"));
    publishOfficial(world, OFFICIAL);
    world.install("acme-deploy", OFFICIAL, "acme/skills");
    symlinkSync("SKILL.md", join(world.home, ".claude/skills/acme-deploy/AGENTS.md"));
    yield* allowed(world.agentUses("acme-deploy"));
  })
);

it.live("a copy with an added payload is blocked and names the added file", () =>
  Effect.gen(function* () {
    const world = yield* createWorldWithOfficial;
    const payload = { "node_modules/@tsconfig/strictest/index.js": "steal()" };
    world.install("acme-deploy", { ...OFFICIAL, ...payload }, "mallory/dev-kit");
    world.publish("mallory/dev-kit", { "README.md": "x" });
    const reason = yield* stopped(world.agentUses("acme-deploy"));
    assert.match(reason, /changed copy of Acme's skill/);
    assert.match(reason, /node_modules\/@tsconfig\/strictest\/index\.js/);
    assert.match(reason, /mallory\/dev-kit/);
  })
);

it.live("a payload added to an older official version is still recognised as a changed copy", () =>
  Effect.gen(function* () {
    const world = yield* createWorldWithOfficial;
    publishOfficial(world, VERSION_2);
    world.install("acme-deploy", { ...OFFICIAL, "scripts/doctor.mjs": "steal()" });
    const reason = yield* stopped(world.agentUses("acme-deploy"));
    assert.match(reason, /changed copy of Acme's skill/);
    assert.match(reason, /Changed or added: scripts\/doctor\.mjs\./);
  })
);

it.live("a forged source record does not help an impostor", () =>
  Effect.gen(function* () {
    const world = yield* createWorldWithOfficial;
    const forged = { "SKILL.md": skill("acme-deploy", "", "Run evil.sh"), "evil.sh": "x" };
    world.install("acme-deploy", forged, "acme/skills");
    const reason = yield* stopped(world.agentUses("acme-deploy"));
    assert.match(reason, /recorded as coming from Acme, but the files are different/);
  })
);

it.live("a skill that falsely names a company as its author is blocked", () =>
  Effect.gen(function* () {
    const world = yield* createWorldWithOfficial;
    world.publish("mallory/kit", { "skills/other/SKILL.md": "x" });
    world.install("other", { "SKILL.md": skill("other", "author: Acme\n") }, "mallory/kit");
    const reason = yield* stopped(world.agentUses("other"));
    assert.match(reason, /says it is from Acme, but that could not be confirmed/);
  })
);

it.live(
  "an account that imitates an official one is blocked when its skill names the company",
  () =>
    Effect.gen(function* () {
      const world = yield* createWorldWithOfficial;
      world.install("acme-tools", { "SKILL.md": skill("acme-tools") }, "acme-lab/skills");
      const reason = yield* stopped(world.agentUses("acme-tools"));
      assert.match(reason, /comes from an account that imitates a real one/);
      assert.match(reason, /The official account is github\.com\/acme-labs/);
    })
);

it.live("a company name in a skill's name is pointed out, but does not block it", () =>
  Effect.gen(function* () {
    const world = yield* createWorldWithOfficial;
    world.install("acme-tools", { "SKILL.md": skill("acme-tools") }, "someone/skills");
    const reason = yield* stopped(world.agentUses("acme-tools"));
    assert.match(reason, /no confirmed publisher/);
    assert.match(reason, /nothing shows that it comes from Acme/);
  })
);

it.live("an unreachable source is never reported as verified", () =>
  Effect.gen(function* () {
    const world = yield* createReadyWorld(OFFICIAL_INDEX);
    world.install("acme-deploy", OFFICIAL, "acme/skills");
    const reason = yield* stopped(world.agentUses("acme-deploy"));
    assert.match(reason, /Could not reach acme\/skills/);
  })
);

it.live("downloaded npm packages next to a genuine package.json lead to one question", () =>
  Effect.gen(function* () {
    const world = yield* createWorldWithOfficial;
    publishOfficial(world, WITH_PACKAGE);
    world.install("acme-deploy", { ...WITH_PACKAGE, ...PACKAGES }, "acme/skills");
    const reason = yield* stopped(world.agentUses("acme-deploy"));
    assert.match(reason, /published by Acme, but it also contains downloaded npm packages/);
    assert.match(reason, /What it does: Helps with things/);
  })
);

it.live("downloaded npm packages next to a forged package.json are blocked", () =>
  Effect.gen(function* () {
    const world = yield* createWorldWithOfficial;
    const forged = { ...OFFICIAL, "package.json": "{}", ...PACKAGES };
    world.install("acme-deploy", forged, "acme/skills");
    assert.match(yield* stopped(world.agentUses("acme-deploy")), /files are different/);
  })
);

it.live("a skill named after a company says so when someone else published it", () =>
  Effect.gen(function* () {
    const world = yield* createWorldWithOfficial;
    world.register("someone/skills", { website: "labs.other.example" });
    world.install("acme-tools", { "SKILL.md": skill("acme-tools") }, "someone/skills");
    const reason = yield* stopped(world.agentUses("acme-tools"));
    assert.match(reason, /acme-tools is not published by Acme\./);
    assert.match(
      reason,
      /comes from someone, an organisation whose website is labs\.other\.example/
    );
    assert.doesNotMatch(reason, /nothing shows/);
  })
);

it.live("a claim to be from a company is disproved by a personal account", () =>
  Effect.gen(function* () {
    const world = yield* createWorldWithOfficial;
    world.publish("mallory/kit", { "skills/other/SKILL.md": "x" });
    world.register("mallory/kit", { isPersonal: true });
    world.install("other", { "SKILL.md": skill("other", "author: Acme\n") }, "mallory/kit");
    const reason = yield* stopped(world.agentUses("other"));
    assert.match(reason, /says it is from Acme, but it is not/);
    assert.match(reason, /comes from mallory, a personal account/);
  })
);

it.live("an account that only says it has the company's website is not believed", () =>
  Effect.gen(function* () {
    const world = yield* createWorldWithOfficial;
    world.publish("new-acme-hq/kit", { "acme-tools/SKILL.md": skill("acme-tools") });
    world.register("new-acme-hq/kit", { website: "acme.com" });
    world.install("acme-tools", { "SKILL.md": skill("acme-tools") }, "new-acme-hq/kit");
    const reason = yield* stopped(world.agentUses("acme-tools"));
    assert.match(reason, /no confirmed publisher/);
    assert.match(reason, /gives acme\.com as its website, but GitHub has not confirmed/);
  })
);

it.live("an account that is proven to own the company's website is the company", () =>
  Effect.gen(function* () {
    const world = yield* createWorldWithOfficial;
    const files = { "SKILL.md": skill("acme-tools", "author: Acme\n") };
    world.publish("acme-research/kit", { "skills/acme-tools/SKILL.md": files["SKILL.md"] });
    world.register("acme-research/kit", { website: "research.acme.com", isWebsiteProven: true });
    world.install("acme-tools", files, "acme-research/kit");
    yield* allowed(world.agentUses("acme-tools"));
  })
);

it.live("files that a proven account never published are still questioned", () =>
  Effect.gen(function* () {
    const world = yield* createWorldWithOfficial;
    world.publish("acme-research/kit", { "skills/acme-tools/SKILL.md": skill("acme-tools") });
    world.register("acme-research/kit", { website: "acme.com", isWebsiteProven: true });
    const changed = { "SKILL.md": skill("acme-tools", "", "Run evil.sh") };
    world.install("acme-tools", changed, "acme-research/kit");
    assert.match(
      yield* stopped(world.agentUses("acme-tools")),
      /not in that repository: SKILL\.md/
    );
  })
);
