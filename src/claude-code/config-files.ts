import { Effect, FileSystem, Option, Schema } from "effect";

/** The files Claude Code and the skills CLI keep about what is installed. Only the fields we use. */

export const OptionalText = Schema.optionalKey(Schema.String);

export const SkillLock = Schema.Struct({
  skills: Schema.Record(
    Schema.String,
    Schema.Struct({
      source: OptionalText,
      sourceUrl: OptionalText,
      sourceType: OptionalText,
      skillPath: OptionalText,
    })
  ),
});

export const InstalledPlugins = Schema.Struct({
  plugins: Schema.Record(
    Schema.String,
    Schema.Array(
      Schema.Struct({
        installPath: Schema.String,
        projectPath: OptionalText,
        gitCommitSha: OptionalText,
      })
    )
  ),
});

export const KnownMarketplaces = Schema.Record(
  Schema.String,
  Schema.Struct({
    source: Schema.Struct({
      source: OptionalText,
      repo: OptionalText,
      url: OptionalText,
      path: OptionalText,
    }),
  })
);

const PluginSource = Schema.Struct({ repo: OptionalText, url: OptionalText, path: OptionalText });

export const MarketplaceCatalog = Schema.Struct({
  metadata: Schema.optionalKey(Schema.Struct({ pluginRoot: OptionalText })),
  plugins: Schema.Array(
    Schema.Struct({
      name: Schema.String,
      source: Schema.optionalKey(Schema.Union([Schema.String, PluginSource])),
    })
  ),
});

export const PluginDirectoryBindings = Schema.Struct({
  bindings: Schema.Record(Schema.String, Schema.Struct({ repositoryKey: OptionalText })),
});

export const PluginManifest = Schema.Struct({
  name: OptionalText,
  description: OptionalText,
  author: Schema.optionalKey(Schema.Union([Schema.String, Schema.Struct({ name: OptionalText })])),
});

export const SyncedSkills = Schema.Struct({
  skills: Schema.Array(Schema.Struct({ name: Schema.String, source: OptionalText })),
});

/**
 * A file that is missing or has an unexpected shape reads as undefined. Callers then know less
 * about a skill's origin, which can only make a check stricter.
 */
export const readConfig = <S extends Schema.ConstraintDecoder<unknown>>(
  schema: S,
  path: string
): Effect.Effect<S["Type"] | undefined, never, FileSystem.FileSystem> =>
  FileSystem.FileSystem.pipe(
    Effect.flatMap((fs) => fs.readFileString(path)),
    Effect.option,
    Effect.map(Option.flatMap(Schema.decodeUnknownOption(Schema.fromJsonString(schema)))),
    Effect.map(Option.getOrUndefined)
  );
