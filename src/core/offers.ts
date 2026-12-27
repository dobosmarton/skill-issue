import { basename, posix } from "node:path";
import { Effect, Option, Schema } from "effect";
import type { Subject } from "./assessment.ts";
import type { SelfDescription } from "./claims.ts";
import type { RepositoryUnavailable } from "./errors.ts";
import { parseFrontmatter } from "./frontmatter.ts";
import { describeManifest, PLUGIN_MANIFEST_FILE, PluginManifest } from "./plugin-manifest.ts";
import type { Repository } from "./repository.ts";
import type { FileMap } from "./skill-files.ts";
import { isInside, isSkillFile, SKILL_FILE, skillFolder } from "./skill-path.ts";

/** A skill or plugin in a repository, before anything is installed. */
export type Offer = Readonly<{
  kind: "skill" | "plugin";
  folder: string;
  name: string;
  /** The names under which it can be listed in a directory of skills. None for a plugin. */
  skillNames: readonly string[];
  /** What it says about itself. A plugin also speaks through each of its skills. */
  self: readonly SelfDescription[];
}>;

type ReadingOffers = Effect.fn.Return<readonly Offer[], RepositoryUnavailable>;

const decodeManifest = Schema.decodeUnknownOption(Schema.fromJsonString(PluginManifest));

/**
 * Reads the files that pass `isWanted`, as text. Unreadable ones count as empty here. They are
 * reported when the whole skill is read, which also keeps it from being verified.
 */
const readMatching = (
  repository: Repository,
  files: FileMap,
  isWanted: (path: string) => boolean
): Effect.Effect<readonly (readonly [string, string])[], RepositoryUnavailable> => {
  const wanted = [...files].filter(([path]) => isWanted(path));
  return repository
    .readFiles(wanted.map(([, blob]) => blob))
    .pipe(
      Effect.map(({ contents }) =>
        wanted.map(([path, blob]) => [path, contents.get(blob)?.toString("utf8") ?? ""])
      )
    );
};

const folderName = (repository: Repository, folder: string): string =>
  basename(folder === "" ? repository.slug : folder);

export const readSkills = Effect.fnUntraced(function* (
  repository: Repository,
  files: FileMap
): ReadingOffers {
  const isHidden = (path: string): boolean =>
    !path.endsWith(SKILL_FILE) && files.has(posix.join(skillFolder(path), SKILL_FILE));
  const skillFiles = yield* readMatching(
    repository,
    files,
    (path) => isSkillFile(path) && !isHidden(path)
  );
  return skillFiles.map(([path, text]) => {
    const folder = skillFolder(path);
    const calledAfter = folderName(repository, folder);
    const { name, description, author } = parseFrontmatter(text);
    return {
      kind: "skill",
      folder,
      name: name ?? calledAfter,
      skillNames: [name ?? calledAfter, calledAfter],
      self: [{ name: name ?? calledAfter, description, author }],
    };
  });
});

const isManifest = (path: string): boolean =>
  path === PLUGIN_MANIFEST_FILE || path.endsWith(`/${PLUGIN_MANIFEST_FILE}`);

/** `skills` are those of the whole repository, as found by `readSkills`. */
export const readPlugins = Effect.fnUntraced(function* (
  repository: Repository,
  files: FileMap,
  skills: readonly Offer[]
): ReadingOffers {
  const manifests = yield* readMatching(repository, files, isManifest);
  return manifests.map(([path, text]) => {
    const folder = path.slice(0, -PLUGIN_MANIFEST_FILE.length).replace(/\/$/, "");
    const manifest = Option.getOrElse(decodeManifest(text), () => ({}));
    const described = describeManifest(manifest, folderName(repository, folder));
    const own = skills.filter((skill) => isInside(skill.folder, folder));
    return {
      kind: "plugin",
      folder,
      name: described.name,
      skillNames: [],
      self: [described, ...own.flatMap((skill) => skill.self)],
    };
  });
});

/** `files` are those in the offer's own folder. */
export const toSubject = (
  { name, skillNames, self, folder }: Offer,
  files: FileMap,
  slug: string,
  commit: string | null
): Subject => ({
  name,
  skillNames,
  self,
  files,
  origin: { repo: slug, folder, commit, label: slug },
});
