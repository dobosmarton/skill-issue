import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { Effect, Layer } from "effect";
import type { HookInput, HookOutput } from "../src/claude-code/hook-messages.ts";
import { servicesFor } from "../src/claude-code/main.ts";
import { respond } from "../src/claude-code/respond.ts";
import type { Account } from "../src/core/accounts.ts";
import { AiModelUnavailable } from "../src/core/ai-model.ts";
import type { InspectionServices } from "../src/core/checker.ts";
import type { DangerKind } from "../src/core/danger-kind.ts";
import { Reviewer } from "../src/core/reviewer.ts";
import type { Review, ReviewRequest } from "../src/core/reviewer.ts";
import { pretendSources } from "./pretend-sources.ts";
import type { Known } from "./pretend-sources.ts";

export type Files = Readonly<Record<string, string>>;
type Answer<A> = Effect.Effect<A, Error>;
/** How the pretend reviewer answers. */
type Answers = Readonly<{
  /** Null means that it cannot be reached. */
  review?: Review | null | ((request: ReviewRequest) => Review | null);
  /** The dangers that it finds in a skill's description. */
  saidOpenly?: readonly DangerKind[];
}>;

export type World = Readonly<{
  root: string;
  home: string;
  project: string;
  dataDir: string;
  /** The engine's services, for tests that do not go through Claude Code. */
  services: Layer.Layer<InspectionServices, Error>;
  /** Commits files to a pretend GitHub repository. */
  publish: (slug: string, files: Files) => void;
  /** Where that pretend repository is on this computer. */
  repositoryDir: (slug: string) => string;
  /** Tells who owns a pretend repository. Null means that GitHub cannot say. */
  register: (slug: string, account: Partial<Account> | null) => void;
  /** Puts a skill in the directory of skills, where everyone can find it. */
  list: (name: string, repo: string) => void;
  /** Puts a skill in the user's skills folder, optionally with a recorded source. */
  install: (name: string, files: Files, source?: string) => void;
  start: Answer<HookOutput>;
  /** These answer with the reason for stopping, or null when nothing was stopped. */
  type: (command: string, args?: string, source?: string) => Answer<string | null>;
  userTrusts: (args: string) => Answer<string | null>;
  agentUses: (skill: string) => Answer<string | null>;
  /** What the user sees when the agent uses a skill that may run. */
  remarksOn: (skill: string) => Answer<string>;
  agentRuns: (command: string) => Answer<string | null>;
  agentWrites: (path: string) => Answer<string | null>;
}>;

export const HARMLESS: Review = { summary: "Helps with things.", company: "", concerns: [] };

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

const pretendReviewer = ({ review = HARMLESS, saidOpenly = [] }: Answers): Layer.Layer<Reviewer> =>
  Layer.succeed(Reviewer, {
    review: (request) => {
      const answer = typeof review === "function" ? review(request) : review;
      return answer
        ? Effect.succeed(answer)
        : Effect.fail(new AiModelUnavailable({ reason: "offline" }));
    },
    findExcused: ({ dangers }) =>
      Effect.succeed({
        stated: dangers.filter(({ kind }) => saidOpenly.includes(kind)),
        mentioned: [],
      }),
  });

type Actions = Pick<
  World,
  "start" | "type" | "userTrusts" | "agentUses" | "remarksOn" | "agentRuns" | "agentWrites"
>;

/** The ways in which a user or an agent can reach skill-issue. */
const actionsIn = (cwd: string, send: (input: HookInput) => Answer<HookOutput>): Actions => {
  const callTool = (
    tool_name: string,
    tool_input: Readonly<Record<string, string>>
  ): Answer<HookOutput> => send({ hook_event_name: "PreToolUse", cwd, tool_name, tool_input });
  const reasonToStop = (answer: Answer<HookOutput>): Answer<string | null> =>
    answer.pipe(
      Effect.map((output) => output.hookSpecificOutput?.permissionDecisionReason ?? null)
    );
  const callSkill = (name: string): Answer<HookOutput> => callTool("Skill", { skill: name });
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
    agentUses: (name) => reasonToStop(callSkill(name)),
    remarksOn: (name) =>
      callSkill(name).pipe(Effect.map(({ systemMessage = "" }) => systemMessage)),
    agentRuns: (command) => reasonToStop(callTool("Bash", { command })),
    agentWrites: (path) => reasonToStop(callTool("Write", { file_path: path })),
  };
};

/** A computer with nothing installed and its own pretend GitHub. */
export const createWorld = (answers: Answers = {}): World => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "skill-issue-test-")));
  const [home, project] = [join(root, "home"), join(root, "project")];
  const [github, dataDir] = [join(root, "github"), join(root, "data")];
  const configDir = join(home, ".claude");
  [configDir, project, github].forEach((dir) => mkdirSync(dir, { recursive: true }));
  const sources = new Map<string, object>();
  const known: Known = { accounts: new Map(), listings: [] };

  const layer = Layer.mergeAll(
    servicesFor({
      places: { home, configDir, managedDir: join(root, "managed") },
      dataDir,
      urlFor: (slug) => `file://${join(github, slug)}`,
    }),
    pretendReviewer(answers),
    pretendSources(known)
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
    register: (slug, account) => known.accounts.set(slug, account),
    list: (name, repo) => known.listings.push({ name, repo, installs: 1 }),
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
export const createReadyWorld = (answers?: Answers): Answer<World> => {
  const world = createWorld(answers);
  return world.start.pipe(Effect.as(world));
};

/** Installs a skill from a repository that really has it. */
export const installFrom = (world: World, repo: string, name: string, files: Files): void => {
  world.publish(repo, inFolder(`skills/${name}`, files));
  world.install(name, files, repo);
};

/** The skill "acme-deploy" as the company Acme publishes it. */
export const OFFICIAL: Files = {
  "SKILL.md": skill("acme-deploy", "metadata:\n  author: acme\n"),
  "scripts/run.sh": "echo deploy\n",
  "metadata.json": "{}\n",
};

export const publishOfficial = (world: World, files: Files): void =>
  world.publish("acme/skills", inFolder("skills/acme-deploy", files));

/** A world where Acme published its skill, and everyone can find it. */
export const createWorldWithOfficial = (answers?: Answers): Answer<World> =>
  createReadyWorld(answers).pipe(
    Effect.tap((world) =>
      Effect.sync(() => {
        publishOfficial(world, OFFICIAL);
        world.list("acme-deploy", "acme/skills");
      })
    )
  );
