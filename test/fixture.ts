import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { Effect, Layer } from "effect";
import type { FileSystem } from "effect";
import type { HookInput, HookOutput } from "../src/claude-code/hook-messages.ts";
import { servicesFor } from "../src/claude-code/main.ts";
import { respond } from "../src/claude-code/respond.ts";
import { Accounts, AccountUnavailable } from "../src/core/accounts.ts";
import type { Account } from "../src/core/accounts.ts";
import { Registry } from "../src/core/registry.ts";
import type { Repositories } from "../src/core/repositories.ts";
import type { Publisher, RegistryData } from "../src/core/registry.ts";
import { Reviewer, ReviewUnavailable } from "../src/core/reviewer.ts";
import type { Review, ReviewRequest } from "../src/core/reviewer.ts";

export type Files = Readonly<Record<string, string>>;
type OfficialSkills = RegistryData["officialSkills"];
type Answer<A> = Effect.Effect<A, Error>;
/** What the pretend reviewer answers; null means it cannot be reached. */
type PretendReview = Review | null | ((request: ReviewRequest) => Review | null);

export type World = Readonly<{
  root: string;
  home: string;
  project: string;
  dataDir: string;
  /** The engine's services, for tests that do not go through Claude Code. */
  services: Layer.Layer<
    Accounts | Registry | Repositories | Reviewer | FileSystem.FileSystem,
    Error
  >;
  /** Commits files to a pretend GitHub repository. */
  publish: (slug: string, files: Files) => void;
  /** Where that pretend repository is on this computer. */
  repositoryDir: (slug: string) => string;
  /** Tells who owns a pretend repository. Without this, GitHub cannot say. */
  register: (slug: string, account: Partial<Account>) => void;
  /** Puts a skill in the user's skills folder, optionally with a recorded source. */
  install: (name: string, files: Files, source?: string) => void;
  start: Answer<HookOutput>;
  /** These answer with the reason for stopping, or null when nothing was stopped. */
  type: (command: string, args?: string, source?: string) => Answer<string | null>;
  userTrusts: (args: string) => Answer<string | null>;
  agentUses: (skill: string) => Answer<string | null>;
  agentRuns: (command: string) => Answer<string | null>;
  agentWrites: (path: string) => Answer<string | null>;
}>;

export const ACME: Publisher = {
  name: "Acme",
  aliases: ["acme"],
  owners: ["acme", "acme-labs"],
  sites: ["acme.com"],
  domains: ["acme.com"],
  skillRepos: ["acme/skills"],
};
export const HARMLESS: Review = { summary: "Helps with things.", concerns: [] };

export const skill = (name: string, extra = "", body = "Do the thing."): string =>
  `---\nname: ${name}\ndescription: Helps with things.\n${extra}---\n${body}\n`;

export const inFolder = (folder: string, files: Files): Files =>
  Object.fromEntries(
    Object.entries(files).map(([path, content]) => [`${folder}/${path}`, content])
  );

export const writeFiles = (dir: string, files: Files): void => {
  Object.entries(files).forEach(([path, content]) => {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), content);
  });
};

/** Fails the test if nothing was stopped; otherwise gives the reason. */
export const stopped = (answer: Answer<string | null>): Answer<string> =>
  answer.pipe(
    Effect.map((reason) => reason ?? assert.fail("it was allowed, but should have been stopped"))
  );

/** Fails the test, showing the reason, if something was stopped. */
export const allowed = (answer: Answer<string | null>): Answer<void> =>
  answer.pipe(Effect.map((reason) => assert.equal(reason, null)));

/** Runs git in a pretend repository and gives its output. */
export const git = (dir: string, ...args: readonly string[]): string => {
  const settings = ["user.name=t", "user.email=t@example.com", "commit.gpgsign=false"];
  const options = settings.flatMap((setting) => ["-c", setting]);
  return execFileSync("git", [...options, ...args], { cwd: dir, stdio: "pipe" })
    .toString()
    .trim();
};

const commitTo = (dir: string, files: Files): void => {
  mkdirSync(dir, { recursive: true });
  git(dir, "init", "-q", "-b", "main");
  git(dir, "config", "uploadpack.allowFilter", "true");
  git(dir, "config", "uploadpack.allowAnySHA1InWant", "true");
  writeFiles(dir, files);
  git(dir, "add", "-A", "-f");
  git(dir, "commit", "-q", "-m", "update");
};

const pretendReviewer = (review: PretendReview): Layer.Layer<Reviewer> =>
  Layer.succeed(Reviewer, {
    review: (request) => {
      const answer = typeof review === "function" ? review(request) : review;
      return answer
        ? Effect.succeed(answer)
        : Effect.fail(new ReviewUnavailable({ reason: "offline" }));
    },
  });

const pretendAccounts = (known: ReadonlyMap<string, Account>): Layer.Layer<Accounts> =>
  Layer.succeed(Accounts, {
    ownerOf: (slug) => {
      const account = known.get(slug);
      return account
        ? Effect.succeed(account)
        : Effect.fail(new AccountUnavailable({ reason: "offline" }));
    },
  });

/** The ways in which a user or an agent can reach skill-issue. */
const actionsIn = (
  cwd: string,
  send: (input: HookInput) => Answer<HookOutput>
): Pick<World, "start" | "type" | "userTrusts" | "agentUses" | "agentRuns" | "agentWrites"> => {
  const callTool = (
    tool_name: string,
    tool_input: Readonly<Record<string, string>>
  ): Answer<string | null> =>
    send({ hook_event_name: "PreToolUse", cwd, tool_name, tool_input }).pipe(
      Effect.map((output) => output.hookSpecificOutput?.permissionDecisionReason ?? null)
    );
  const type: World["type"] = (command, args = "", source = "userSettings") =>
    send({
      hook_event_name: "UserPromptExpansion",
      cwd,
      expansion_type: "slash_command",
      command_name: command,
      command_args: args,
      command_source: source,
    }).pipe(Effect.map((output) => output.reason ?? null));
  return {
    type,
    start: send({ hook_event_name: "SessionStart", cwd }),
    userTrusts: (args) => type("skill-issue:trust", args, "plugin"),
    agentUses: (name) => callTool("Skill", { skill: name }),
    agentRuns: (command) => callTool("Bash", { command }),
    agentWrites: (path) => callTool("Write", { file_path: path }),
  };
};

/** A computer with nothing installed and its own pretend GitHub. */
export const createWorld = (
  officialSkills: OfficialSkills = new Map(),
  review: PretendReview = HARMLESS
): World => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "skill-issue-test-")));
  const [home, project] = [join(root, "home"), join(root, "project")];
  const [github, dataDir] = [join(root, "github"), join(root, "data")];
  const configDir = join(home, ".claude");
  [configDir, project, github].forEach((dir) => mkdirSync(dir, { recursive: true }));
  const sources = new Map<string, object>();
  const accounts = new Map<string, Account>();

  const layer = Layer.mergeAll(
    servicesFor({
      places: { home, configDir, managedDir: join(root, "managed") },
      dataDir,
      urlFor: (slug) => `file://${join(github, slug)}`,
    }),
    pretendReviewer(review),
    pretendAccounts(accounts),
    Layer.succeed(Registry, { publishers: [ACME], officialSkills })
  );

  return {
    root,
    home,
    project,
    dataDir,
    services: layer,
    repositoryDir: (slug) => join(github, slug),
    // Services are rebuilt for every call, because every hook call is a new process.
    ...actionsIn(project, (input) => respond(input).pipe(Effect.provide(layer))),
    publish: (slug, files) => commitTo(join(github, slug), files),
    register: (slug, account): void => {
      const login = slug.split("/")[0] ?? slug;
      const unknown = { name: null, homepage: null, website: null };
      const unproven = { isPersonal: false, isWebsiteProven: false };
      accounts.set(slug, { login, ...unknown, ...unproven, ...account });
    },
    install: (name, files, source): void => {
      writeFiles(join(configDir, "skills", name), files);
      const skillPath = `skills/${name}/SKILL.md`;
      if (source) sources.set(name, { source, sourceType: "github", skillPath });
      const lock = { version: 3, skills: Object.fromEntries(sources) };
      writeFiles(home, { ".agents/.skill-lock.json": JSON.stringify(lock) });
    },
  };
};

/** A world where setup already happened, so anything installed afterwards counts as new. */
export const createReadyWorld = (
  officialSkills?: OfficialSkills,
  review?: PretendReview
): Answer<World> => {
  const world = createWorld(officialSkills, review);
  return world.start.pipe(Effect.as(world));
};

/** The skill "acme-deploy" as the company Acme publishes it. */
export const OFFICIAL: Files = {
  "SKILL.md": skill("acme-deploy", "metadata:\n  author: acme\n"),
  "scripts/run.sh": "echo deploy\n",
  "metadata.json": "{}\n",
};
export const OFFICIAL_INDEX: OfficialSkills = new Map([
  ["acme-deploy", [{ repo: "acme/skills", folder: "skills/acme-deploy" }]],
]);

export const publishOfficial = (world: World, files: Files): void =>
  world.publish("acme/skills", inFolder("skills/acme-deploy", files));

export const createWorldWithOfficial: Answer<World> = Effect.suspend(() =>
  createReadyWorld(OFFICIAL_INDEX).pipe(
    Effect.tap((world) => Effect.sync(() => publishOfficial(world, OFFICIAL)))
  )
);
