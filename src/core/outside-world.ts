import { join } from "node:path";
import { Layer } from "effect";
import type { FileSystem, Path, Redacted } from "effect";
import { FetchHttpClient } from "effect/http";
import { KeyValueStore, Persistence } from "effect/persistence";
import type { PlatformError } from "effect/PlatformError";
import { Accounts } from "./accounts.ts";
import { AccountProof } from "./proof/account-proof.ts";
import { HostNames } from "./proof/host-names.ts";
import { KnownWebsites } from "./proof/known-websites.ts";
import { McpRegistry } from "./proof/mcp-registry.ts";
import { WebPages } from "./proof/web-pages.ts";
import { WebsiteLists } from "./proof/website-lists.ts";
import { SkillDirectory } from "./skill-directory.ts";

type Options = Readonly<{
  /** Where answers and lists are kept. It can be deleted at any time. */
  dir: string;
  /** The list of well-known websites that comes with the tool. */
  majesticFile: string;
  /** The second list. Without this file, it is downloaded once a month. */
  trancoFile?: string;
  /** Without one, GitHub answers 60 questions an hour. */
  githubToken?: Redacted.Redacted;
}>;

/** Everything that others are asked about publishers. */
export type OutsideWorld = Accounts | AccountProof | KnownWebsites | SkillDirectory | WebsiteLists;

export const answersIn = (dir: string): string => join(dir, "answers");

/** Who is asked what: every source on the internet, with a memory on disk for its answers. */
export const outsideWorld = ({
  dir,
  githubToken,
  ...files
}: Options): Layer.Layer<OutsideWorld, PlatformError, FileSystem.FileSystem | Path.Path> => {
  const accounts = Accounts.layer(githubToken === undefined ? {} : { token: githubToken });
  const lists = WebsiteLists.layer({ dir: join(dir, "lists"), ...files });
  const proof = AccountProof.layer.pipe(
    Layer.provide(Layer.mergeAll(HostNames.layer, McpRegistry.layer, WebPages.layer))
  );
  const memory = Persistence.layerKvs.pipe(
    Layer.provide(KeyValueStore.layerFileSystem(answersIn(dir)))
  );
  return Layer.mergeAll(accounts, SkillDirectory.layer, proof, KnownWebsites.layer).pipe(
    Layer.provideMerge(lists),
    Layer.provide(FetchHttpClient.layer),
    Layer.provide(memory)
  );
};
