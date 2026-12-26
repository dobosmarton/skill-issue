import { dirname, join, resolve } from "node:path";
import { Context, Effect, FileSystem, Layer } from "effect";
import type { Unit } from "../core/checker.ts";
import type { Lookup } from "./lookup.ts";
import type { Places } from "./places.ts";
import { isWithin, pluginAnswersTo, pluginUnits } from "./plugins.ts";
import { asManaged, commandUnits, skillUnits, syncedUnits } from "./skill-folders.ts";
import type { FindingUnits, Units } from "./skill-folders.ts";

const PROJECT_CONCURRENCY = 8;
const SKILL_CONCURRENCY = 16;
const PLUGIN_CONCURRENCY = 4;

const allOf = (groups: readonly Units[]): Units =>
  Effect.all(groups, { concurrency: "unbounded" }).pipe(Effect.map((units) => units.flat()));

const pluginsIn = ({ configDir }: Places, cwd: string): Units =>
  pluginUnits(join(configDir, "plugins"), cwd);

const userUnits = ({ home, configDir }: Places): Units =>
  allOf([
    skillUnits(join(configDir, "skills"), join(home, ".agents", ".skill-lock.json")),
    commandUnits(join(configDir, "commands")),
    syncedUnits(join(configDir, "skills", "synced")),
  ]);

const managedUnits = ({ managedDir }: Places): Units =>
  skillUnits(join(managedDir, ".claude", "skills"), null).pipe(
    Effect.map((units) => units.map(asManaged))
  );

const projectSkills = (dir: string): Units =>
  skillUnits(join(dir, ".claude", "skills"), join(dir, "skills-lock.json"));

const ancestorsOf = (dir: string): readonly string[] =>
  dirname(dir) === dir ? [dir] : [dir, ...ancestorsOf(dirname(dir))];

/** Claude Code also loads the skills of every folder above the current one. */
const projectUnits = ({ home, configDir }: Places, cwd: string): Units => {
  const isProject = (dir: string): boolean =>
    dir !== home && join(dir, ".claude") !== resolve(configDir);
  return Effect.forEach(
    ancestorsOf(resolve(cwd)).filter(isProject),
    (dir) => allOf([projectSkills(dir), commandUnits(join(dir, ".claude", "commands"))]),
    { concurrency: PROJECT_CONCURRENCY }
  ).pipe(Effect.map((units) => units.flat()));
};

const answersTo =
  (name: string) =>
  (unit: Unit): Lookup<boolean> =>
    unit.label === name || unit.kind !== "skill"
      ? Effect.succeed(unit.label === name)
      : unit.self.pipe(
          Effect.map((descriptions) => descriptions.some((self) => self.name === name))
        );

/** "plugin:skill", or "folder:skill" for a skill in a subfolder of the project. */
const locateQualified = Effect.fnUntraced(function* (
  name: string,
  cwd: string,
  plugins: readonly Unit[],
  loose: readonly Unit[]
): FindingUnits {
  const colon = name.lastIndexOf(":");
  const [prefix, rest] = [name.slice(0, colon), name.slice(colon + 1)];
  const named = plugins.filter((unit) => unit.label === prefix.split(":")[0]);
  if (named.length > 0) return named;

  const nested = join(resolve(cwd), prefix);
  const nestedSkills = isWithin(nested, resolve(cwd)) ? yield* projectSkills(nested) : [];
  const inFolder = yield* Effect.filter(nestedSkills, answersTo(rest));
  if (inFolder.length > 0) return inFolder;
  return yield* Effect.filter(
    loose.filter((unit) => unit.managed),
    answersTo(rest)
  );
});

const locate = Effect.fnUntraced(function* (
  places: Places,
  name: string,
  cwd: string
): FindingUnits {
  const loose = yield* allOf([userUnits(places), projectUnits(places, cwd), managedUnits(places)]);
  const direct = yield* Effect.filter(loose, answersTo(name), { concurrency: SKILL_CONCURRENCY });
  if (direct.length > 0) return direct;

  const plugins = yield* pluginsIn(places, cwd);
  if (name.includes(":")) return yield* locateQualified(name, cwd, plugins, loose);
  return yield* Effect.filter(plugins, (unit) => pluginAnswersTo(unit, name), {
    concurrency: PLUGIN_CONCURRENCY,
  });
});

const make = Effect.fnUntraced(function* (
  places: Places
): Effect.fn.Return<InstalledSkills["Service"], never, FileSystem.FileSystem> {
  const files = yield* Effect.context<FileSystem.FileSystem>();
  return {
    locate: (name, cwd) => locate(places, name, cwd).pipe(Effect.provideContext(files)),
    forUser: (cwd) =>
      allOf([userUnits(places), pluginsIn(places, cwd)]).pipe(Effect.provideContext(files)),
  };
});

/** Knows where Claude Code keeps skills, and where each one says it came from. */
export class InstalledSkills extends Context.Service<
  InstalledSkills,
  {
    /**
     * Finds what a skill name refers to. Several places can hold the same name; all are returned
     * so the caller can require every one of them to pass.
     */
    readonly locate: (name: string, cwd: string) => Effect.Effect<readonly Unit[]>;
    /** Everything installed for this user account, not the things a project brings along. */
    readonly forUser: (cwd: string) => Effect.Effect<readonly Unit[]>;
  }
>()("skill-issue/claude-code/InstalledSkills") {
  static readonly layer = (
    places: Places
  ): Layer.Layer<InstalledSkills, never, FileSystem.FileSystem> =>
    Layer.effect(InstalledSkills, make(places));
}
