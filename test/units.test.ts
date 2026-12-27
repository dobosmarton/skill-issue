import assert from "node:assert/strict";
import { mkdtempSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "@effect/vitest";
import { Effect } from "effect";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { readSkillFiles } from "../src/core/skill-files.ts";
import { parseFrontmatter } from "../src/core/frontmatter.ts";
import { readSkills } from "../src/core/offers.ts";
import type { Repository } from "../src/core/repository.ts";
import { findInstalls } from "../src/core/install-command.ts";
import { toSlug } from "../src/core/source.ts";
import { findClaims, findMentions, imitatedAccount, isNamedAfter } from "../src/core/claims.ts";
import { Registry } from "../src/core/registry.ts";
import { runningClaude } from "../src/claude-code/running-claude.ts";
import { skill, writeFiles } from "./fixture.ts";

const registry = Effect.runSync(Registry.pipe(Effect.provide(Registry.layer)));
const fingerprint = (path: string): Effect.Effect<string, Error> =>
  readSkillFiles(path).pipe(
    Effect.map((read) => read.fingerprint),
    Effect.provide(NodeServices.layer)
  );
const claimed = (description: string, author: string | null = null): readonly string[] =>
  findClaims(registry, { name: "x", description, author }).map((claim) => claim.publisher.name);

it("frontmatter: reads nested authors and folded descriptions", () => {
  const text =
    "---\nname: 'a-skill'\ndescription: >-\n  First line\n  second line.\nmetadata:\n  author: vercel\n---\nbody";
  assert.deepEqual(parseFrontmatter(text), {
    name: "a-skill",
    description: "First line second line.",
    author: "vercel",
  });
  assert.equal(parseFrontmatter("no frontmatter").name, null);
});

it("frontmatter: reads escaped characters, so that they cannot hide a name", () => {
  const describe = (value: string): string | null =>
    parseFrontmatter(`---\ndescription: ${value}\n---`).description;
  assert.equal(
    describe(String.raw`"asks to \"review\" in C:\\work"`),
    String.raw`asks to "review" in C:\work`
  );
  assert.equal(describe(String.raw`"By \x56erce\u006c, \U00000056ercel"`), "By Vercel, Vercel");
  assert.equal(describe("'the company''s skill'"), "the company's skill");
  assert.equal(describe(String.raw`Keeps C:\new as it is`), String.raw`Keeps C:\new as it is`);
});

it.effect("offers: SKILL.md wins from a file that differs only in capitals", () =>
  Effect.gen(function* () {
    // Written out, because most Macs cannot keep these two files in one folder.
    const files = new Map([
      ["both/SKILL.md", "normal"],
      ["both/Skill.md", "decoy"],
      ["small/skill.md", "small"],
    ]);
    const repository: Repository = {
      slug: "someone/tools",
      resolve: () => Effect.die("not used"),
      entries: () => Effect.die("not used"),
      match: () => Effect.die("not used"),
      readFiles: (blobs) =>
        Effect.succeed({
          contents: new Map(blobs.map((blob) => [blob, Buffer.from(skill(blob))])),
          notDownloaded: new Set(),
        }),
    };
    const skills = yield* readSkills(repository, files);
    assert.deepEqual(
      skills.map(({ name, folder }) => [name, folder]),
      [
        ["normal", "both"],
        ["small", "small"],
      ]
    );
  })
);

it("claims: an ordinary word in a name does not mean the company of that name", () => {
  const isAbout = (name: string): boolean =>
    findMentions(registry, name).some((publisher) => isNamedAfter(name, publisher));
  assert.equal(isAbout("linear-algebra"), false);
  assert.equal(isAbout("Linear"), true);
  assert.equal(isAbout("google-calendar"), true);
});

it("claims: recognises a skill presenting itself as the company's own", () => {
  assert.deepEqual(claimed("Guidelines from Vercel Engineering."), ["Vercel"]);
  assert.deepEqual(claimed("The official Stripe skill."), ["Stripe"]);
  assert.deepEqual(claimed("Supabase's official helper."), ["Supabase"]);
  assert.deepEqual(claimed("Maintained by the Hugging Face team."), ["Hugging Face"]);
  assert.deepEqual(claimed("Helps.", "Vercel, Inc."), ["Vercel"]);
  assert.deepEqual(claimed("Helps.", "Anthropic <support@anthropic.com>"), ["Anthropic"]);
});

it("claims: sees through lookalike and invisible characters", () => {
  assert.deepEqual(claimed("Helps.", "V\u0435rcel"), ["Vercel"]);
  assert.deepEqual(claimed("The official Str\u200Bipe skill."), ["Stripe"]);
});

it("claims: a skill about a product is not a claim to be from the company", () => {
  assert.deepEqual(claimed("Deploy to Vercel and read data from Stripe."), []);
  assert.deepEqual(claimed("Building serverless APIs on Cloudflare Workers."), []);
  assert.deepEqual(claimed("Import issues from Linear.", "vercelfan"), []);
  assert.deepEqual(
    findMentions(registry, "cloudflare-workers-development").map((p) => p.name),
    ["Cloudflare"]
  );
  assert.deepEqual(findMentions(registry, "exponential-backoff"), []);
});

it("accounts: spots one-letter imitations but not the real account", () => {
  assert.equal(imitatedAccount(registry, "vercel-lab/agent-skills"), "vercel-labs");
  assert.equal(imitatedAccount(registry, "vercle/skills"), "vercel");
  assert.equal(imitatedAccount(registry, "vercel-labs/agent-skills"), null);
  assert.equal(imitatedAccount(registry, "mattpocock/skills"), null);
});

it.live("fingerprint: covers every file, including hidden and vendored ones", () =>
  Effect.gen(function* () {
    const dir = mkdtempSync(join(tmpdir(), "skill-issue-files-"));
    writeFiles(dir, { "SKILL.md": "a" });
    const before = yield* fingerprint(dir);
    const payloads = [".git/hooks/x", "node_modules/x/index.js", ".DS_Store", ".in_use/12"];
    const after = yield* Effect.forEach(payloads, (path) => {
      writeFiles(dir, { [path]: "payload" });
      return fingerprint(dir);
    });
    assert.equal(new Set([before, ...after]).size, payloads.length + 1);
  })
);

it.live("fingerprint: ignores genuine marker files and follows links", () =>
  Effect.gen(function* () {
    const dir = mkdtempSync(join(tmpdir(), "skill-issue-files-"));
    writeFiles(dir, { "skill/SKILL.md": "a", "outside.sh": "one" });
    const before = yield* fingerprint(join(dir, "skill"));
    writeFiles(dir, {
      "skill/.in_use/9115": '{"pid":9115,"procStart":"Sun May 17 21:29:53 2026"}',
      "skill/.DS_Store": "\0\0\0\u0001Bud1rest",
    });
    assert.equal(yield* fingerprint(join(dir, "skill")), before);
    symlinkSync(join(dir, "outside.sh"), join(dir, "skill", "run.sh"));
    const linked = yield* fingerprint(join(dir, "skill"));
    writeFiles(dir, { "outside.sh": "two" });
    assert.notEqual(yield* fingerprint(join(dir, "skill")), linked);
  })
);

it("install commands: finds the source in the usual variants", () => {
  const one = (command: string): string => {
    const [first] = findInstalls(command);
    return first ? [first.source, ...first.skills].join(" ") : "none";
  };
  assert.equal(one("npx skills add owner/repo"), "owner/repo");
  assert.equal(
    one("cd app && npx -y skills@latest add owner/repo -s one two -y"),
    "owner/repo one two"
  );
  assert.equal(one("npx skills add -g -a claude-code owner/repo --skill=one"), "owner/repo one");
  assert.equal(one("npx skills add -a claude-code cursor -s one owner/repo"), "owner/repo one");
  assert.equal(one("bunx skills i https://github.com/owner/repo"), "https://github.com/owner/repo");
  assert.equal(one("DISABLE_TELEMETRY=1 npx skills add 'owner/repo@one'"), "owner/repo one");
  assert.equal(one("npx add-skill owner/repo"), "owner/repo");
  assert.equal(
    one("npx skills add git@github.com:owner/repo.git"),
    "git@github.com:owner/repo.git"
  );
  assert.equal(one("npx skills list"), "none");
  assert.equal(one("cat skills/readme.md && git add skills"), "none");
});

it("sources: reads GitHub addresses and nothing else", () => {
  assert.equal(toSlug("https://github.com/owner/repo.git"), "owner/repo");
  assert.equal(toSlug("git@github.com:owner/repo.git"), "owner/repo");
  assert.equal(toSlug("https://github.com/owner/repo/tree/main/skills/x"), "owner/repo");
  assert.equal(toSlug("https://github.com.evil.io/owner/repo"), null);
  assert.equal(toSlug("https://evil.io/github.com/owner"), null);
  assert.equal(toSlug("../local/path"), null);
});

it.live("without a known Claude process, the one on the PATH is used", () =>
  Effect.gen(function* () {
    const notClaude = [undefined, "", "1; rm x", String(process.pid)];
    const commands = yield* Effect.forEach(notClaude, runningClaude);
    assert.deepEqual([...new Set(commands)], ["claude"]);
  }).pipe(Effect.provide(NodeServices.layer))
);
