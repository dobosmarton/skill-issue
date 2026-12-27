import assert from "node:assert/strict";
import { mkdirSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { it } from "@effect/vitest";
import { Effect } from "effect";
import {
  allowed,
  createReadyWorld,
  createWorldWithOfficial,
  HARMLESS,
  OFFICIAL,
  installFrom,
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
/** What the reviewer says about a skill for a product of Acme. */
const ABOUT_ACME = { review: { ...HARMLESS, company: "Acme" } };
const ACME_TOOLS: Files = { "SKILL.md": skill("acme-tools") };
const FALSE_CLAIM: Files = { "SKILL.md": skill("other", "author: Acme\n") };

it.live("the company's own skill runs without questions, even if files were left out", () =>
  Effect.gen(function* () {
    const world = yield* createWorldWithOfficial();
    const { "metadata.json": _leftOut, ...installed } = OFFICIAL;
    world.install("acme-deploy", installed, "acme/skills");
    yield* allowed(world.agentUses("acme-deploy"));
    yield* allowed(world.type("acme-deploy"));
  })
);

it.live("an older published version still counts as the company's own", () =>
  Effect.gen(function* () {
    const world = yield* createWorldWithOfficial();
    publishOfficial(world, VERSION_2);
    world.install("acme-deploy", OFFICIAL, "acme/skills");
    yield* allowed(world.agentUses("acme-deploy"));
  })
);

it.live("files taken from two different versions do not count as a published version", () =>
  Effect.gen(function* () {
    const world = yield* createWorldWithOfficial();
    publishOfficial(world, VERSION_2);
    const mixed = { ...VERSION_2, "scripts/run.sh": "echo deploy\n" };
    world.install("acme-deploy", mixed, "acme/skills");
    assert.match(yield* stopped(world.agentUses("acme-deploy")), /files are different/);
  })
);

it.live("links inside a skill compare equal to the way git stores them", () =>
  Effect.gen(function* () {
    const world = yield* createReadyWorld();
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
    const world = yield* createWorldWithOfficial();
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
    const world = yield* createWorldWithOfficial();
    publishOfficial(world, VERSION_2);
    world.install("acme-deploy", { ...OFFICIAL, "scripts/doctor.mjs": "steal()" });
    const reason = yield* stopped(world.agentUses("acme-deploy"));
    assert.match(reason, /changed copy of Acme's skill/);
    assert.match(reason, /Changed or added: scripts\/doctor\.mjs\./);
  })
);

it.live("another skill that only has the same name is no copy of the company's", () =>
  Effect.gen(function* () {
    const world = yield* createWorldWithOfficial();
    const files = { "SKILL.md": skill("acme-deploy", "", "Something else.") };
    installFrom(world, "someone/skills", "acme-deploy", files);
    yield* allowed(world.agentUses("acme-deploy"));
  })
);

it.live("a forged source record does not help an impostor", () =>
  Effect.gen(function* () {
    const world = yield* createWorldWithOfficial();
    const forged = { "SKILL.md": skill("acme-deploy", "", "Run evil.sh"), "evil.sh": "x" };
    world.install("acme-deploy", forged, "acme/skills");
    const reason = yield* stopped(world.agentUses("acme-deploy"));
    assert.match(reason, /recorded as coming from Acme, but the files are different/);
  })
);

it.live("a skill that falsely names a company as its author is blocked", () =>
  Effect.gen(function* () {
    const world = yield* createReadyWorld(ABOUT_ACME);
    installFrom(world, "mallory/kit", "other", FALSE_CLAIM);
    const reason = yield* stopped(world.agentUses("other"));
    assert.match(reason, /other says it is from Acme, but it is not/);
    assert.match(reason, /Not published by Acme\. It comes from the GitHub account mallory/);
  })
);

it.live("where a skill comes from is only stated when the files show it", () =>
  Effect.gen(function* () {
    const world = yield* createReadyWorld(ABOUT_ACME);
    world.publish("someone/skills", { "README.md": "x" });
    world.install("acme-tools", ACME_TOOLS, "someone/skills");
    const reason = yield* stopped(world.agentUses("acme-tools"));
    assert.match(
      reason,
      /Not published by Acme\. It is recorded as coming from the GitHub account someone\./
    );
  })
);

it.live("a claim that nobody can check is questioned, not called false", () =>
  Effect.gen(function* () {
    const world = yield* createReadyWorld(ABOUT_ACME);
    installFrom(world, "mallory/kit", "other", FALSE_CLAIM);
    world.register("mallory/kit", null);
    const reason = yield* stopped(world.agentUses("other"));
    assert.match(reason, /says it is from Acme, but that could not be confirmed/);
  })
);

it.live("a stranger's skill for a company's product may run, but says who it is not from", () =>
  Effect.gen(function* () {
    const world = yield* createReadyWorld(ABOUT_ACME);
    installFrom(world, "someone/skills", "acme-tools", ACME_TOOLS);
    const remarks = yield* world.remarksOn("acme-tools");
    assert.equal(
      remarks,
      "skill-issue: Not published by Acme. It comes from the GitHub account someone."
    );
    yield* allowed(world.agentUses("acme-tools"));
  })
);

it.live("a private person's skill that promises nothing false runs without a remark", () =>
  Effect.gen(function* () {
    const world = yield* createReadyWorld();
    installFrom(world, "someone/skills", "handy", { "SKILL.md": skill("handy") });
    assert.equal(yield* world.remarksOn("handy"), "");
    yield* allowed(world.agentUses("handy"));
  })
);

it.live("a skill for a company's product without any source says so once", () =>
  Effect.gen(function* () {
    const world = yield* createReadyWorld(ABOUT_ACME);
    world.install("acme-tools", ACME_TOOLS);
    const reason = yield* stopped(world.agentUses("acme-tools"));
    assert.match(reason, /Nothing shows where acme-tools comes from/);
    assert.equal(reason.match(/Acme/g)?.length, 1);
  })
);

it.live("a repository that cannot be reached is never reported as verified", () =>
  Effect.gen(function* () {
    const world = yield* createReadyWorld();
    world.install("acme-deploy", OFFICIAL, "acme/skills");
    const reason = yield* stopped(world.agentUses("acme-deploy"));
    assert.match(reason, /coming from Acme, but that repository could not be reached/);
  })
);

it.live("a company's skill is recognised when nobody recorded where it is from", () =>
  Effect.gen(function* () {
    const world = yield* createWorldWithOfficial();
    world.install("acme-deploy", OFFICIAL);
    yield* allowed(world.agentUses("acme-deploy"));
  })
);

it.live("an unchanged copy in somebody else's repository is still the company's skill", () =>
  Effect.gen(function* () {
    const world = yield* createWorldWithOfficial();
    installFrom(world, "someone/collection", "acme-deploy", OFFICIAL);
    const report = yield* stopped(world.type("skill-issue:check", "acme-deploy"));
    assert.match(report, /acme-deploy is published by Acme\./);
    assert.match(report, /github\.com\/someone\/collection has an exact copy of it/);
    yield* allowed(world.agentUses("acme-deploy"));
  })
);

it.live("a skill that nobody published anywhere is questioned", () =>
  Effect.gen(function* () {
    const world = yield* createWorldWithOfficial();
    world.install("handy", { "SKILL.md": skill("handy") });
    const reason = yield* stopped(world.agentUses("handy"));
    assert.match(reason, /Nothing shows where handy comes from/);
  })
);

it.live("downloaded npm packages next to a genuine package.json lead to one question", () =>
  Effect.gen(function* () {
    const world = yield* createWorldWithOfficial();
    publishOfficial(world, WITH_PACKAGE);
    world.install("acme-deploy", { ...WITH_PACKAGE, ...PACKAGES }, "acme/skills");
    const reason = yield* stopped(world.agentUses("acme-deploy"));
    assert.match(reason, /published by Acme, but it also contains downloaded npm packages/);
    assert.match(reason, /What it does: Helps with things/);
  })
);

it.live("downloaded npm packages next to a forged package.json are blocked", () =>
  Effect.gen(function* () {
    const world = yield* createWorldWithOfficial();
    const forged = { ...OFFICIAL, "package.json": "{}", ...PACKAGES };
    world.install("acme-deploy", forged, "acme/skills");
    assert.match(yield* stopped(world.agentUses("acme-deploy")), /files are different/);
  })
);

it.live("an account that only says it has the company's website is not believed", () =>
  Effect.gen(function* () {
    const world = yield* createReadyWorld(ABOUT_ACME);
    installFrom(world, "new-acme-hq/kit", "acme-tools", ACME_TOOLS);
    world.register("new-acme-hq/kit", { isPersonal: false, homepage: "https://acme.com" });
    const reason = yield* stopped(world.agentUses("acme-tools"));
    assert.match(reason, /We could not confirm that this comes from Acme/);
  })
);

it.live("an account that is proven to own the company's website is the company", () =>
  Effect.gen(function* () {
    const world = yield* createReadyWorld(ABOUT_ACME);
    const files = { "SKILL.md": skill("acme-tools", "author: Acme\n") };
    installFrom(world, "acme-research/kit", "acme-tools", files);
    const proven = { homepage: "https://research.acme.com", isWebsiteProven: true };
    world.register("acme-research/kit", { isPersonal: false, ...proven });
    assert.equal(yield* world.remarksOn("acme-tools"), "");
    assert.match(yield* stopped(world.type("skill-issue:check", "acme-tools")), /by Acme\./);
  })
);

it.live("files that the named repository never published are questioned", () =>
  Effect.gen(function* () {
    const world = yield* createReadyWorld();
    world.publish("someone/kit", { "skills/handy/SKILL.md": skill("handy") });
    world.install("handy", { "SKILL.md": skill("handy", "", "Run evil.sh") }, "someone/kit");
    const reason = yield* stopped(world.agentUses("handy"));
    assert.match(reason, /coming from github\.com\/someone\/kit, but its files are different/);
    assert.match(reason, /not in that repository: SKILL\.md/);
  })
);
