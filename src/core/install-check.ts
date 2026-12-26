import { basename } from "node:path";
import { Effect } from "effect";
import { assess } from "./assess.ts";
import type { Assessment, Subject } from "./assessment.ts";
import { findClaims, findMentions } from "./claims.ts";
import type { SelfDescription } from "./claims.ts";
import type { RepositoryUnavailable } from "./errors.ts";
import { parseFrontmatter } from "./frontmatter.ts";
import type { InstallRequest } from "./install-command.ts";
import { publisherOfHost, publisherOfRepo, Registry } from "./registry.ts";
import type { RegistryData } from "./registry.ts";
import { Repositories } from "./repositories.ts";
import type { Repository } from "./repository.ts";
import type { FileMap } from "./skill-files.ts";
import { isSkillFile, skillFolder } from "./skill-path.ts";
import { toSlug } from "./source.ts";

/** A skill in a repository that is about to be installed. */
type OfferedSkill = Readonly<{
  folder: string;
  /** Its folder name, and the name it gives itself. */
  names: readonly string[];
  self: SelfDescription;
}>;

const CHECK_CONCURRENCY = 3;
/** Sites where anyone can publish. Their names do not say who published something. */
const CODE_HOSTS = new Set(["github.com", "gitlab.com"]);
const LOCAL_PATH = /^[./~]/;

const hostOf = (source: string): string | null => {
  if (LOCAL_PATH.test(source)) return null;
  const url = URL.parse(source.includes("://") ? source : `https://${source}`);
  const host = url?.hostname.toLowerCase();
  return host?.includes(".") ? host : null;
};

/** Stops websites that carry a company's name but are not the company's. */
const checkWebsite = (source: string, registry: RegistryData): Assessment | null => {
  const host = hostOf(source);
  if (host === null || CODE_HOSTS.has(host) || publisherOfHost(registry, host)) return null;
  const [named] = findMentions(registry, host.replace(/\./g, " "));
  if (!named) return null;
  return {
    verdict: "blocked",
    headline: `${host} uses the name ${named.name}, but it is not one of ${named.name}'s websites.`,
    details: [`${named.name}'s own sites: ${named.domains.join(", ")}.`],
  };
};

const readOfferedSkills = Effect.fnUntraced(function* (
  repository: Repository,
  slug: string,
  files: FileMap
): Effect.fn.Return<readonly OfferedSkill[], RepositoryUnavailable> {
  const skillFiles = [...files].filter(([path]) => isSkillFile(path));
  const texts = yield* repository.readText(skillFiles.map(([, blob]) => blob));
  return skillFiles.map(([path, blob]) => {
    const folder = skillFolder(path);
    const folderName = basename(folder === "" ? slug : folder);
    const { name, description, author } = parseFrontmatter(texts.get(blob) ?? "");
    return {
      folder,
      names: name ? [folderName, name] : [folderName],
      self: { name: name ?? folderName, description, author },
    };
  });
});

const filesInFolder = (files: FileMap, folder: string): FileMap => {
  if (folder === "") return files;
  const inside = [...files].filter(([path]) => path.startsWith(`${folder}/`));
  return new Map(inside.map(([path, blob]) => [path.slice(folder.length + 1), blob]));
};

/** Most skills claim nothing and share no official name; those skip the slow comparison. */
const needsComparison = ({ names, self }: OfferedSkill, registry: RegistryData): boolean =>
  names.some((name) => registry.officialSkills.has(name.toLowerCase())) ||
  findClaims(registry, self).length > 0;

/** Finds the first impostor among the skills an install command would add from a repository. */
const checkRepository = Effect.fnUntraced(function* (
  repository: Repository,
  slug: string,
  wanted: readonly string[]
): Effect.fn.Return<Assessment | null, RepositoryUnavailable, Registry | Repositories> {
  const registry = yield* Registry;
  const files = yield* repository.files("");
  const isWanted = ({ names }: OfferedSkill): boolean =>
    wanted.length === 0 || names.some((name) => wanted.includes(name));
  const toSubject = ({ folder, names, self }: OfferedSkill): Subject => ({
    name: self.name,
    aliases: names,
    self: [self],
    files: filesInFolder(files, folder),
    origin: { repo: slug, folder, commit: null, label: slug },
  });

  const offered = yield* readOfferedSkills(repository, slug, files);
  const suspicious = offered.filter((skill) => isWanted(skill) && needsComparison(skill, registry));
  const results = yield* Effect.forEach(suspicious, (skill) => assess(toSubject(skill)), {
    concurrency: CHECK_CONCURRENCY,
  });
  return results.find((result) => result.verdict === "blocked") ?? null;
});

/**
 * Checks a source before anything is downloaded into a skills folder. Unknown publishers and
 * unreachable sources pass here: the skill still has to be approved before it can run, so the
 * user is asked only once.
 */
export const checkInstall = Effect.fnUntraced(function* ({
  source,
  skills,
}: InstallRequest): Effect.fn.Return<Assessment | null, never, Registry | Repositories> {
  const registry = yield* Registry;
  const slug = toSlug(source);
  if (slug === null) return checkWebsite(source, registry);
  if (publisherOfRepo(registry, slug) !== null) return null;
  const repositories = yield* Repositories;
  return yield* repositories.open(slug).pipe(
    Effect.flatMap((repository) => checkRepository(repository, slug, skills)),
    Effect.orElseSucceed(() => null)
  );
});
