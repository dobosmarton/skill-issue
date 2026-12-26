import { basename, dirname, join, normalize, sep } from "node:path";
import { Effect } from "effect";
import type { FileSystem } from "effect";
import type { Origin } from "../core/assessment.ts";
import type { Unit } from "../core/checker.ts";
import type { SelfDescription } from "../core/claims.ts";
import { SKILL_FILE } from "../core/skill-path.ts";
import { toSlug } from "../core/source.ts";
import {
  InstalledPlugins,
  KnownMarketplaces,
  MarketplaceCatalog,
  PluginDirectoryBindings,
  PluginManifest,
  readConfig,
} from "./config-files.ts";
import { isDirectory, namesIn } from "./lookup.ts";
import { describeSkillFile } from "./skill-folders.ts";
import type { FindingUnits } from "./skill-folders.ts";

type Finding<A> = Effect.fn.Return<A, never, FileSystem.FileSystem>;

/** A plugin as Claude Code names it: "plugin@marketplace". */
type PluginId = Readonly<{ key: string; plugin: string; marketplace: string }>;
type InstalledPlugin = (typeof InstalledPlugins.Type)["plugins"][string][number];

const SEARCH_DEPTH = 5;
const FOLDER_CONCURRENCY = 8;
const FILE_CONCURRENCY = 16;

const parsePluginId = (key: string): PluginId => {
  const at = key.lastIndexOf("@");
  return { key, plugin: key.slice(0, at), marketplace: key.slice(at + 1) };
};

export const isWithin = (child: string, parent: string): boolean =>
  child === parent || child.startsWith(parent + sep);

const findSkillFiles = Effect.fnUntraced(function* (
  dir: string,
  depth: number
): Finding<readonly string[]> {
  const found = yield* Effect.forEach(
    yield* namesIn(dir),
    Effect.fnUntraced(function* (name): Finding<readonly string[]> {
      const path = join(dir, name);
      if (name === SKILL_FILE) return [path];
      if (depth === 0 || name === "node_modules") return [];
      return (yield* isDirectory(path)) ? yield* findSkillFiles(path, depth - 1) : [];
    }),
    { concurrency: FOLDER_CONCURRENCY }
  );
  return found.flat();
});

const describePlugin = Effect.fnUntraced(function* (
  path: string
): Finding<readonly SelfDescription[]> {
  const skillFiles = yield* findSkillFiles(path, SEARCH_DEPTH);
  const skills = yield* Effect.forEach(skillFiles, describeSkillFile, {
    concurrency: FILE_CONCURRENCY,
  });
  const manifest = yield* readConfig(PluginManifest, join(path, ".claude-plugin", "plugin.json"));
  if (!manifest) return skills;
  const { name = basename(path), description = null, author } = manifest;
  const authorName = typeof author === "string" ? author : author?.name;
  return [{ name, description, author: authorName ?? null }, ...skills];
});

/** Plugins from Claude's plugin directory are recorded as "github.com/owner/repo#folder". */
const directoryOrigin = Effect.fnUntraced(function* (
  pluginsDir: string,
  { key }: PluginId,
  commit: string | null
): Finding<Origin | null> {
  const bindingsFile = join(pluginsDir, "plugin-directory-bindings.json");
  const directory = yield* readConfig(PluginDirectoryBindings, bindingsFile);
  const [address, folder = ""] = directory?.bindings[key]?.repositoryKey?.split("#") ?? [];
  return address ? { repo: toSlug(address), folder, commit, label: address } : null;
});

const marketplaceOrigin = Effect.fnUntraced(function* (
  pluginsDir: string,
  { plugin, marketplace }: PluginId,
  commit: string | null
): Finding<Origin> {
  const known = yield* readConfig(KnownMarketplaces, join(pluginsDir, "known_marketplaces.json"));
  const market = known?.[marketplace]?.source;
  const marketLabel = market?.repo ?? market?.url ?? market?.path ?? marketplace;

  const marketDir = join(pluginsDir, "marketplaces", marketplace);
  const catalogFile = join(marketDir, ".claude-plugin", "marketplace.json");
  const catalog = yield* readConfig(MarketplaceCatalog, catalogFile);
  const source = catalog?.plugins.find((entry) => entry.name === plugin)?.source;
  if (typeof source === "string") {
    const path = normalize(join(catalog?.metadata?.pluginRoot ?? "", source));
    const folder = path.replaceAll(sep, "/").replace(/^\.\/?|\/$/g, "");
    const isLocal = market?.source === "directory";
    return { repo: isLocal ? null : toSlug(marketLabel), folder, commit, label: marketLabel };
  }
  const label = source?.repo ?? source?.url ?? marketLabel;
  return { repo: toSlug(label), folder: source?.path ?? "", commit, label };
});

const pluginUnit = Effect.fnUntraced(function* (
  pluginsDir: string,
  id: PluginId,
  { installPath, gitCommitSha }: InstalledPlugin
): FindingUnits {
  if (!(yield* isDirectory(installPath))) return [];
  const commit = gitCommitSha ?? null;
  const origin =
    (yield* directoryOrigin(pluginsDir, id, commit)) ??
    (yield* marketplaceOrigin(pluginsDir, id, commit));
  const self = describePlugin(installPath);
  return [{ kind: "plugin", label: id.plugin, path: installPath, origin, managed: false, self }];
});

/** The plugins that are active in a folder: the user's own, and those of the project. */
export const pluginUnits = Effect.fnUntraced(function* (
  pluginsDir: string,
  cwd: string
): FindingUnits {
  const installed = yield* readConfig(InstalledPlugins, join(pluginsDir, "installed_plugins.json"));
  const records = Object.entries(installed?.plugins ?? {}).flatMap(([key, plugins]) =>
    plugins.map((plugin) => ({ id: parsePluginId(key), plugin }))
  );
  const active = records.filter(
    ({ plugin }) => plugin.projectPath === undefined || isWithin(cwd, plugin.projectPath)
  );
  const units = yield* Effect.forEach(
    active,
    ({ id, plugin }) => pluginUnit(pluginsDir, id, plugin),
    { concurrency: FOLDER_CONCURRENCY }
  );
  // The same folder can be recorded for several projects.
  return [...new Map(units.flat().map((unit) => [unit.path, unit])).values()];
});

/** Whether typing or calling this name would load something from the plugin. */
export const pluginAnswersTo = Effect.fnUntraced(function* (
  unit: Unit,
  name: string
): Finding<boolean> {
  if (unit.label === name) return true;
  const skillFiles = yield* findSkillFiles(unit.path, SEARCH_DEPTH);
  if (skillFiles.some((file) => basename(dirname(file)) === name)) return true;
  return (yield* unit.self).some((self) => self.name === name);
});
