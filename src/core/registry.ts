import { Context, Effect, Layer, Schema } from "effect";
import officialSkillsJson from "../../data/official-skills.json" with { type: "json" };
import publishersJson from "../../data/publishers.json" with { type: "json" };

export const Publisher = Schema.Struct({
  name: Schema.NonEmptyString,
  /** Lowercase names the company goes by. */
  aliases: Schema.NonEmptyArray(Schema.String),
  /** True for names such as "Linear", because "linear-algebra" is not named after the company. */
  isOrdinaryWord: Schema.optionalKey(Schema.Boolean),
  /** GitHub accounts proven to belong to the company; see scripts/verify-publishers.ts. */
  owners: Schema.NonEmptyArray(Schema.String),
  sites: Schema.Array(Schema.String),
  domains: Schema.NonEmptyArray(Schema.String),
  skillRepos: Schema.Array(Schema.String),
});
export type Publisher = typeof Publisher.Type;

/** Repository → skill name → folder. */
const OfficialSkillIndex = Schema.Record(
  Schema.String,
  Schema.Record(Schema.String, Schema.String)
);

export type OfficialSkill = Readonly<{ repo: string; folder: string }>;

export type RegistryData = Readonly<{
  publishers: readonly Publisher[];
  /** Lowercase skill name → where the official version lives. */
  officialSkills: ReadonlyMap<string, readonly OfficialSkill[]>;
}>;

const groupByName = (index: typeof OfficialSkillIndex.Type): RegistryData["officialSkills"] => {
  const skills = Object.entries(index).flatMap(([repo, folders]) =>
    Object.entries(folders).map(([name, folder]) => ({ name, repo, folder }))
  );
  return Map.groupBy(skills, (skill) => skill.name);
};

/** The companies we know, and the skills they publish. */
export class Registry extends Context.Service<Registry, RegistryData>()(
  "skill-issue/core/Registry"
) {
  static readonly layer = Layer.effect(
    Registry,
    Effect.gen(function* () {
      const publishers = yield* Schema.decodeUnknownEffect(Schema.NonEmptyArray(Publisher))(
        publishersJson
      );
      const index = yield* Schema.decodeUnknownEffect(OfficialSkillIndex)(officialSkillsJson);
      return { publishers, officialSkills: groupByName(index) };
    })
  );
}

export const ownerOf = (repo: string): string => repo.split("/")[0]?.toLowerCase() ?? "";

export const publisherOfRepo = (registry: RegistryData, repo: string | null): Publisher | null => {
  if (repo === null) return null;
  const owner = ownerOf(repo);
  const isOwner = (known: string): boolean => known.toLowerCase() === owner;
  return registry.publishers.find((publisher) => publisher.owners.some(isOwner)) ?? null;
};

export const ownsHost = (publisher: Publisher, host: string): boolean =>
  publisher.domains.some((domain) => host === domain || host.endsWith(`.${domain}`));

export const publisherOfHost = (registry: RegistryData, host: string): Publisher | null =>
  registry.publishers.find((publisher) => ownsHost(publisher, host)) ?? null;
