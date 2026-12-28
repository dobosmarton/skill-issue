import { join } from "node:path";
import { Layer } from "effect";
import type { FileSystem, Path, Redacted } from "effect";
import { FetchHttpClient } from "effect/http";
import type { PlatformError } from "effect/PlatformError";
import type { AiModel } from "../core/ai-model.ts";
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

/** The engine as the website uses it. The caller decides which model reviews. */
export const engine = (
  options: Options
): Layer.Layer<
  OutsideWorld | Repositories | Reviewer,
  PlatformError,
  AiModel | FileSystem.FileSystem | Path.Path
> =>
  Layer.mergeAll(
    outsideWorld({ ...options, majesticFile: MAJESTIC_FILE }),
    githubRepositories({ token: options.githubToken }).pipe(Layer.provide(FetchHttpClient.layer)),
    Reviewer.layer
  );
