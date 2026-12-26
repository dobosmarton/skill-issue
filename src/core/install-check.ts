import { Effect } from "effect";
import type { Accounts } from "./accounts.ts";
import { assess } from "./assess.ts";
import type { Assessment } from "./assessment.ts";
import { findClaims, findMentions } from "./claims.ts";
import type { RepositoryUnavailable } from "./errors.ts";
import { toFileMap } from "./git.ts";
import type { InstallRequest } from "./install-command.ts";
import { readSkills, toSubject } from "./offers.ts";
import type { Offer } from "./offers.ts";
import { publisherOfHost, publisherOfRepo, Registry } from "./registry.ts";
import type { RegistryData } from "./registry.ts";
import { Repositories } from "./repositories.ts";
import type { Repository } from "./repository.ts";
import type { FileMap } from "./skill-files.ts";
import { hostOf, toSlug } from "./source.ts";

type Services = Accounts | Registry | Repositories;

const CHECK_CONCURRENCY = 3;
/** Sites where anyone can publish. Their names do not say who published something. */
const CODE_HOSTS = new Set(["github.com", "gitlab.com"]);
const LOCAL_PATH = /^[./~]/;

/** Finds websites that carry a company's name but are not the company's. */
export const checkWebsite = (source: string, registry: RegistryData): Assessment | null => {
  const host = LOCAL_PATH.test(source) ? null : hostOf(source);
  if (host === null || CODE_HOSTS.has(host) || publisherOfHost(registry, host)) return null;
  const [named] = findMentions(registry, host.replace(/\./g, " "));
  if (!named) return null;
  return {
    verdict: "blocked",
    headline: `${host} uses the name ${named.name}, but it is not one of ${named.name}'s websites.`,
    details: [`${named.name}'s own sites: ${named.domains.join(", ")}.`],
  };
};

const filesInFolder = (files: FileMap, folder: string): FileMap => {
  if (folder === "") return files;
  const inside = [...files].filter(([path]) => path.startsWith(`${folder}/`));
  return new Map(inside.map(([path, blob]) => [path.slice(folder.length + 1), blob]));
};

const namesOf = ({ name, aliases }: Offer): readonly string[] => [name, ...aliases];

/** Most skills claim nothing and share no official name; those skip the slow comparison. */
const needsComparison = (offer: Offer, registry: RegistryData): boolean =>
  namesOf(offer).some((name) => registry.officialSkills.has(name.toLowerCase())) ||
  offer.self.some((self) => findClaims(registry, self).length > 0);

/** Finds the first impostor among the skills an install command would add from a repository. */
const checkRepository = Effect.fnUntraced(function* (
  repository: Repository,
  slug: string,
  wanted: readonly string[]
): Effect.fn.Return<Assessment | null, RepositoryUnavailable, Services> {
  const registry = yield* Registry;
  const files = toFileMap(yield* repository.entries(""));
  const isWanted = (offer: Offer): boolean =>
    wanted.length === 0 || namesOf(offer).some((name) => wanted.includes(name));
  const offered = yield* readSkills(repository, files);
  const suspicious = offered.filter((skill) => isWanted(skill) && needsComparison(skill, registry));
  const results = yield* Effect.forEach(
    suspicious,
    (skill) => assess(toSubject(skill, filesInFolder(files, skill.folder), slug, null)),
    { concurrency: CHECK_CONCURRENCY }
  );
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
}: InstallRequest): Effect.fn.Return<Assessment | null, never, Services> {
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
