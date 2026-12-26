import { basename, dirname, join } from "node:path";
import { Effect } from "effect";
import type { FileSystem } from "effect";
import type { Origin } from "../core/assessment.ts";
import type { Unit } from "../core/checker.ts";
import type { SelfDescription } from "../core/claims.ts";
import { parseFrontmatter } from "../core/frontmatter.ts";
import { SKILL_FILE } from "../core/skill-path.ts";
import { toSlug } from "../core/source.ts";
import { readConfig, SkillLock, SyncedSkills } from "./config-files.ts";
import { isDirectory, isFile, namesIn, textOf } from "./lookup.ts";
import type { Lookup } from "./lookup.ts";

export type Units = Lookup<readonly Unit[]>;
export type FindingUnits = Effect.fn.Return<readonly Unit[], never, FileSystem.FileSystem>;
type LockEntry = (typeof SkillLock.Type)["skills"][string];

const FOLDER_CONCURRENCY = 16;
const NO_SOURCE: Origin = { repo: null, folder: null, commit: null, label: "not recorded" };

export const asManaged = (unit: Unit): Unit => ({ ...unit, managed: true });

export const describeSkillFile = (file: string): Lookup<SelfDescription> =>
  textOf(file).pipe(
    Effect.map(parseFrontmatter),
    Effect.map((frontmatter) => ({
      ...frontmatter,
      name: frontmatter.name ?? basename(dirname(file)),
    }))
  );

const recordedOrigin = (entry: LockEntry | undefined): Origin => {
  const label = entry?.sourceUrl ?? entry?.source;
  if (!entry || !label) return NO_SOURCE;
  return {
    repo: entry.sourceType === "local" ? null : toSlug(label),
    folder: entry.skillPath ? dirname(entry.skillPath).replace(/^\.$/, "") : null,
    commit: null,
    label,
  };
};

const skillUnit = (path: string, origin: Origin): Unit => ({
  kind: "skill",
  label: basename(path),
  path,
  origin,
  managed: false,
  self: describeSkillFile(join(path, SKILL_FILE)).pipe(Effect.map((self) => [self])),
});

/** The skills in a folder, with the sources that the skills CLI wrote down in its lock file. */
export const skillUnits = Effect.fnUntraced(function* (
  dir: string,
  lockFile: string | null
): FindingUnits {
  const isSkill = (name: string): Lookup<boolean> => isFile(join(dir, name, SKILL_FILE));
  const names = yield* Effect.filter(yield* namesIn(dir), isSkill, {
    concurrency: FOLDER_CONCURRENCY,
  });
  const lock = lockFile === null ? undefined : yield* readConfig(SkillLock, lockFile);
  return names.map((name) => skillUnit(join(dir, name), recordedOrigin(lock?.skills[name])));
});

const commandUnit = (path: string, prefix: string): Unit => ({
  kind: "command",
  label: `${prefix}${basename(path, ".md")}`,
  path,
  origin: NO_SOURCE,
  managed: false,
  self: describeSkillFile(path).pipe(Effect.map((self) => [self])),
});

/** Command files. One in a subfolder is called "folder:name". */
export const commandUnits = Effect.fnUntraced(function* (dir: string, prefix = ""): FindingUnits {
  const found = yield* Effect.forEach(
    yield* namesIn(dir),
    Effect.fnUntraced(function* (name): FindingUnits {
      const path = join(dir, name);
      if (name.endsWith(".md")) return [commandUnit(path, prefix)];
      return (yield* isDirectory(path)) ? yield* commandUnits(path, `${prefix}${name}:`) : [];
    })
  );
  return found.flat();
});

/** One account's skills. Those by Anthropic count as managed. */
const syncedAccount = Effect.fnUntraced(function* (dir: string): FindingUnits {
  const manifest = yield* readConfig(SyncedSkills, join(dir, "manifest.json"));
  const official = (manifest?.skills ?? [])
    .filter((skill) => skill.source?.startsWith("anthropic"))
    .map((skill) => skill.name);
  const units = yield* skillUnits(dir, null);
  return units.map((unit) => (official.includes(unit.label) ? asManaged(unit) : unit));
});

/** Skills that Claude itself downloads from the user's Claude account. */
export const syncedUnits = Effect.fnUntraced(function* (dir: string): FindingUnits {
  const accounts = yield* namesIn(dir);
  const found = yield* Effect.forEach(accounts, (account) => syncedAccount(join(dir, account)));
  return found.flat();
});
