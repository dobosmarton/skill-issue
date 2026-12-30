import assert from "node:assert/strict";
import { rmSync } from "node:fs";
import { join } from "node:path";
import { Effect, Layer } from "effect";
import type { Scope } from "effect";
import { HttpServer } from "effect/http";
import { HttpApiTest } from "effect/http-api";
import { Persistence } from "effect/persistence";
import type { RateLimiter } from "effect/persistence";
import type { Assessment } from "../src/core/assessment.ts";
import { Agents } from "../src/web/agents/agents.ts";
import { Api } from "../src/web/api.ts";
import type { Choice, EarlierCheck, FoundRepository, Report } from "../src/web/api.ts";
import { Checks } from "../src/web/checks.ts";
import { ReportMemory } from "../src/web/report-memory.ts";
import { apiHandlers } from "../src/web/routes.ts";
import { vercelFunction } from "../src/web/vercel/function.ts";
import type { VercelFunction } from "../src/web/vercel/function.ts";
import { memoryLimiter } from "../src/web/visitor-limits.ts";
import { git, writeFiles } from "./fixture.ts";
import type { Files, World } from "./fixture.ts";
import type { Storage } from "./storage-fixture.ts";

type Asking<A> = Effect.Effect<A, Error, Scope.Scope>;

/** The website as its page sees it. */
export type Website = Readonly<{
  /** The repository or folder that a link leads to. */
  open: (link: string) => Asking<FoundRepository>;
  /** The skills that a link leads to. */
  find: (link: string) => Asking<readonly Choice[]>;
  /** The verdict on a link to a website instead of a repository. */
  judge: (link: string) => Asking<Assessment>;
  /** The report on the only skill that a link leads to. */
  check: (link: string) => Asking<Report>;
  /** The message for a link that cannot be checked. */
  problem: (link: string) => Asking<string>;
  /** The list of what was checked on earlier days. */
  earlier: Asking<readonly EarlierCheck[]>;
}>;

/** A complete report on the only skill in a repository. */
export const reportOn = (repo: string, known: Partial<Assessment> = {}): Report => ({
  repo,
  commit: "a".repeat(40),
  folder: "",
  kind: "skill",
  name: "handy",
  description: null,
  assessment: {
    verdict: "unknown",
    headline: "",
    details: [],
    problems: [],
    dangers: [],
    isReviewed: true,
    ...known,
  },
  checkedOn: "1970-01-01",
  hasOthers: false,
});

/** What answers the website's questions. By default it remembers nothing from an earlier start. */
export const checksIn = (
  world: World,
  storage: Storage = Persistence.layerMemory
): Layer.Layer<Checks, Error> =>
  Checks.layer.pipe(
    Layer.provide(ReportMemory.layer({ version: "test", storage })),
    Layer.provide(world.services)
  );

type AgentOptions = Readonly<{ checksPerDay?: number; storage?: Storage }>;

export const agentsWith = ({
  checksPerDay = 50,
  storage = Persistence.layerMemory,
}: AgentOptions = {}): Layer.Layer<Agents> =>
  Agents.layer({ checksPerDay, storage, limiter: memoryLimiter });

type Services = Checks | Agents | RateLimiter.RateLimiter;

/** Everything that the website needs, for people and for agents. */
export const servicesIn = (
  world: World,
  storage?: Storage,
  agents?: AgentOptions
): Layer.Layer<Services, Error> =>
  Layer.mergeAll(checksIn(world, storage), agentsWith(agents), memoryLimiter);

export const startFunction = (...known: Parameters<typeof servicesIn>): VercelFunction =>
  vercelFunction(servicesIn(...known));

export const openWebsite = Effect.fnUntraced(function* (
  world: World,
  storage?: Storage
): Effect.fn.Return<Website, Error, Scope.Scope> {
  const handlers = apiHandlers.pipe(
    Layer.provide(checksIn(world, storage)),
    Layer.provide(memoryLimiter)
  );
  const context = yield* Layer.build(Layer.mergeAll(handlers, HttpServer.layerServices));
  const client = yield* HttpApiTest.groups(Api, ["checks"]).pipe(Effect.provideContext(context));

  const open: Website["open"] = Effect.fnUntraced(function* (link) {
    const found = yield* client.find({ query: { link } });
    return found._tag === "Repository" ? found : assert.fail("it is not a repository");
  });
  const find: Website["find"] = (link) => open(link).pipe(Effect.map(({ choices }) => choices));
  return {
    open,
    find,
    judge: Effect.fnUntraced(function* (link) {
      const found = yield* client.find({ query: { link } });
      return found._tag === "Website" ? found.assessment : assert.fail("it is not a website");
    }),
    check: Effect.fnUntraced(function* (link) {
      const [choice, ...others] = yield* find(link);
      if (!choice || others.length > 0) return assert.fail("it does not lead to one skill");
      const { repo, commit, folder, kind } = choice;
      return yield* client.check({ query: { repo, commit, folder, kind } });
    }),
    problem: (link) =>
      client.find({ query: { link } }).pipe(
        Effect.match({
          onFailure: ({ message }) => message,
          onSuccess: () => assert.fail("it should not have been possible to check it"),
        })
      ),
    earlier: client.earlier(),
  };
});

/** Commits to a new branch, and goes back to the main one. */
export const publishBranch = (world: World, slug: string, name: string, files: Files): void => {
  const dir = world.repositoryDir(slug);
  git(dir, "checkout", "-q", "-b", name);
  writeFiles(dir, files);
  git(dir, "add", "-A");
  git(dir, "commit", "-q", "-m", name);
  git(dir, "checkout", "-q", "main");
};

/** Damages a pretend repository, so that these files can no longer be downloaded from it. */
export const loseFiles = (world: World, slug: string, paths: readonly string[]): void => {
  const dir = world.repositoryDir(slug);
  paths.forEach((path) => {
    const id = git(dir, "rev-parse", `HEAD:${path}`);
    rmSync(join(dir, ".git", "objects", id.slice(0, 2), id.slice(2)));
  });
};

/** Makes a commit that no branch or tag holds, as GitHub does for commits in someone's fork. */
export const publishFork = (world: World, slug: string, files: Files): string => {
  const dir = world.repositoryDir(slug);
  publishBranch(world, slug, "fork", files);
  const commit = git(dir, "rev-parse", "fork");
  git(dir, "branch", "-q", "-D", "fork");
  return commit;
};
