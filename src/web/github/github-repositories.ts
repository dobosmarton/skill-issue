import { Effect, Layer } from "effect";
import type { Redacted } from "effect";
import type { HttpClient } from "effect/http";
import type { ReadingRepository } from "../../core/errors.ts";
import { keepOpen, Repositories } from "../../core/repositories.ts";
import { openRepository } from "../../core/repository.ts";
import type { Repository } from "../../core/repository.ts";
import { makeGithub } from "./github.ts";
import type { Github } from "./github.ts";
import { filesOf } from "./remote-files.ts";
import { historiesOf } from "./remote-history.ts";
import { versionsOf } from "./remote-versions.ts";
import { findRemote } from "./remote.ts";

const openRemote = Effect.fnUntraced(function* (
  github: Github,
  slug: string
): ReadingRepository<Repository> {
  const remote = yield* findRemote(github, slug);
  return openRepository({
    slug,
    ...(yield* filesOf(remote)),
    versions: versionsOf(remote),
    history: yield* historiesOf(remote),
  });
});

type Options = Readonly<{
  /** GitHub answers these questions only when it knows who asks. It needs no rights at all. */
  token: Redacted.Redacted;
}>;

/** Reads repositories through GitHub's API, without downloading them. */
export const githubRepositories = ({
  token,
}: Options): Layer.Layer<Repositories, never, HttpClient.HttpClient> =>
  Layer.effect(
    Repositories,
    makeGithub(token).pipe(Effect.flatMap((github) => keepOpen((slug) => openRemote(github, slug))))
  );
