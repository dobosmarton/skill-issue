import { join } from "node:path";
import { Cache, Clock, Context, DateTime, Effect, Exit, FileSystem, Layer, Option } from "effect";
import type { PlatformError } from "effect/PlatformError";
import type { ChildProcessSpawner } from "effect/process/ChildProcessSpawner";
import { clonedRepository } from "./cloned-repository.ts";
import { RepositoryUnavailable } from "./errors.ts";
import type { FromRepository } from "./errors.ts";
import { gitFor, NETWORK_RETRY } from "./git.ts";
import type { RunGit } from "./git.ts";
import { openRepository } from "./repository.ts";
import type { Repository } from "./repository.ts";
import { isSlug } from "./source.ts";

export type RepositoryOptions = Readonly<{
  cacheDir: string;
  /** Replaced in tests, so that they need no network. */
  urlFor?: (slug: string) => string;
}>;

type Services = FileSystem.FileSystem | ChildProcessSpawner;

/** One repository on GitHub, and the local clone that belongs to it. */
type Remote = Readonly<{
  slug: string;
  url: string;
  cacheDir: string;
  dir: string;
  git: RunGit<ChildProcessSpawner>;
}>;

const FRESH_MS = 60_000;
/** A repository that could not be opened is tried again soon. */
const RETRY_AFTER_MS = 5_000;
const MAX_OPEN = 64;

const githubUrl = (slug: string): string => `https://github.com/${slug}.git`;

const inClone =
  ({ dir, git }: Remote): RunGit<ChildProcessSpawner> =>
  (args, input) =>
    git([`--git-dir=${dir}`, ...args], input);

const refresh = Effect.fnUntraced(function* (
  remote: Remote
): Effect.fn.Return<void, RepositoryUnavailable, Services> {
  const { slug, dir } = remote;
  const fs = yield* FileSystem.FileSystem;
  const git = inClone(remote);
  const newest = "HEAD:refs/heads/tip";
  const { ok } = yield* git(["fetch", "-q", "--no-tags", "--force", "origin", newest]);
  if (!ok) return yield* new RepositoryUnavailable({ slug, reason: "it could not be updated" });
  yield* git(["symbolic-ref", "HEAD", "refs/heads/tip"]);
  const now = yield* DateTime.nowAsDate;
  yield* fs.utimes(dir, now, now).pipe(Effect.ignore);
}, Effect.retry(NETWORK_RETRY));

/** Clones next to the final folder and renames, so a parallel check never sees half a clone. */
const clone = Effect.fnUntraced(
  function* ({ slug, url, cacheDir, dir, git }: Remote) {
    const fs = yield* FileSystem.FileSystem;
    const partial = yield* fs.makeTempDirectoryScoped({ directory: cacheDir, prefix: "clone-" });
    const target = join(partial, "repo.git");
    const options = ["-q", "--bare", "--filter=blob:none", "--single-branch"];
    const { ok } = yield* git(["clone", ...options, "--", url, target]);
    if (!ok) {
      return yield* new RepositoryUnavailable({ slug, reason: "it could not be downloaded" });
    }
    // Losing this race is fine: another check has just put the same clone there.
    yield* fs.rename(target, dir).pipe(Effect.ignore);
  },
  Effect.scoped,
  (cloned, { slug }) =>
    cloned.pipe(
      Effect.catchTag("PlatformError", ({ message }) =>
        Effect.fail(new RepositoryUnavailable({ slug, reason: message }))
      )
    ),
  Effect.retry(NETWORK_RETRY)
);

/** When the clone was last updated, or null if there is none. */
const lastUpdated = Effect.fnUntraced(function* (
  dir: string
): Effect.fn.Return<number | null, never, FileSystem.FileSystem> {
  const fs = yield* FileSystem.FileSystem;
  const info = yield* fs.stat(dir).pipe(Effect.option);
  if (Option.isNone(info)) return null;
  return Option.match(info.value.mtime, { onNone: () => 0, onSome: (time) => time.getTime() });
});

const openRemote = Effect.fnUntraced(function* (
  remote: Remote
): Effect.fn.Return<Repository, RepositoryUnavailable, Services> {
  const services = yield* Effect.context<ChildProcessSpawner>();
  const updatedAt = yield* lastUpdated(remote.dir);
  if (updatedAt === null) yield* clone(remote);
  else if ((yield* Clock.currentTimeMillis) - updatedAt >= FRESH_MS) yield* refresh(remote);

  const git = inClone(remote);
  return openRepository(
    clonedRepository(remote.slug, (args, input) =>
      git(args, input).pipe(Effect.provideContext(services))
    )
  );
});

/** Keeps repositories open for a while, so that a check asks for each of them only once. */
export const keepOpen = Effect.fnUntraced(function* (
  open: (slug: string) => FromRepository<Repository>
): Effect.fn.Return<Repositories["Service"]> {
  const openValid = (slug: string): FromRepository<Repository> =>
    isSlug(slug)
      ? open(slug)
      : Effect.fail(
          new RepositoryUnavailable({ slug, reason: "it is not a valid repository name" })
        );
  const cache = yield* Cache.makeWith(openValid, {
    capacity: MAX_OPEN,
    timeToLive: (exit) => (Exit.isSuccess(exit) ? FRESH_MS : RETRY_AFTER_MS),
  });
  return { open: (slug) => Cache.get(cache, slug.toLowerCase()) };
});

const make = Effect.fnUntraced(function* ({
  cacheDir,
  urlFor = githubUrl,
}: RepositoryOptions): Effect.fn.Return<Repositories["Service"], PlatformError, Services> {
  const fs = yield* FileSystem.FileSystem;
  const services = yield* Effect.context<Services>();
  yield* fs.makeDirectory(cacheDir, { recursive: true });

  return yield* keepOpen((slug) => {
    const url = urlFor(slug);
    const dir = join(cacheDir, `${slug.replace("/", "__")}.git`);
    const remote: Remote = { slug, url, cacheDir, dir, git: gitFor(slug, url) };
    return openRemote(remote).pipe(Effect.provideContext(services));
  });
});

/** Public GitHub repositories. */
export class Repositories extends Context.Service<
  Repositories,
  { readonly open: (slug: string) => FromRepository<Repository> }
>()("skill-issue/core/Repositories") {
  /** Keeps them as small local clones that hold history but no file contents. */
  static readonly layer = (
    options: RepositoryOptions
  ): Layer.Layer<Repositories, PlatformError, Services> =>
    Layer.effect(Repositories, make(options));
}
