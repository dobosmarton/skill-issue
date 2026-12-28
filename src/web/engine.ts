import { join } from "node:path";
import { Layer, Redacted } from "effect";
import type { FileSystem, Path } from "effect";
import { FetchHttpClient } from "effect/http";
import type { PlatformError } from "effect/PlatformError";
import type { Claude } from "../core/claude.ts";
import { outsideWorld } from "../core/outside-world.ts";
import type { OutsideWorld } from "../core/outside-world.ts";
import type { Repositories } from "../core/repositories.ts";
import { Reviewer } from "../core/reviewer.ts";
import { githubRepositories } from "./github/github-repositories.ts";

type Options = Readonly<{
  githubToken: Redacted.Redacted;
  /** Where answers about publishers are kept. It can be deleted at any time. */
  dir: string;
  /** Without this file, the Tranco list is downloaded into `dir`. */
  trancoFile?: string;
}>;

/** The list of well-known websites, which the build puts next to the code. */
const MAJESTIC_FILE = join(import.meta.dirname, "majestic.txt.gz");

/** The engine as the website uses it. The caller decides how Claude is asked. */
export const engine = ({
  githubToken,
  ...places
}: Options): Layer.Layer<
  OutsideWorld | Repositories | Reviewer,
  PlatformError,
  Claude | FileSystem.FileSystem | Path.Path
> => {
  const token = Redacted.value(githubToken);
  return Layer.mergeAll(
    outsideWorld({ ...places, majesticFile: MAJESTIC_FILE, githubToken: token }),
    githubRepositories({ token }).pipe(Layer.provide(FetchHttpClient.layer)),
    Reviewer.layer
  );
};
