import type { TextFile } from "./contents.ts";
import { captured, isDocument, runnablePart } from "./runnable.ts";
import { isSkillFile } from "./skill-path.ts";

/** What instructions put in front of a path to mean the skill's own folder. */
const OWN_FOLDER =
  /^(?:\.\/|\{baseDir\}\/|\$\{?CLAUDE_(?:SKILL_DIR|PLUGIN_ROOT)\}?\/|(?:\S*\/)?skills\/[\w.-]+\/)+/;
/** Where a skill keeps its own programs. Other paths usually mean the user's project. */
const PROGRAM_FOLDER = /^(?:scripts|bin)\//;
const RUN =
  /(?:^|[\s;&|("'`])(?:(?:ba|z|da)?sh|python3?|uv\s+run|node|tsx|bun|perl|ruby|source)\s+(?:-\S+\s+)*["']?([^\s"'`;&|)]*\/[\w.-]+)/gim;
const RUN_DIRECTLY = /(?:^|[;&|(`])\s*["']?([^\s"'`;&|)=]*\/(?:scripts|bin)\/[\w./-]*\w)/gim;

const nameOf = (path: string): string => path.slice(path.lastIndexOf("/") + 1);

/** The path inside the skill, or null for a program that is somewhere else. */
const ownPath = (written: string): string | null => {
  const path = written.replace(OWN_FOLDER, "");
  return path !== written || PROGRAM_FOLDER.test(path) ? path : null;
};

/**
 * Programs that the instructions run, but that the skill does not contain. Nobody can say what
 * those do. A file of the same name anywhere in the skill counts as found, because instructions
 * are often written for another folder.
 */
export const findMissingFiles = (
  texts: readonly TextFile[],
  paths: readonly string[]
): readonly string[] => {
  const present = new Set(paths.map(nameOf));
  const run = texts
    .filter((file) => isSkillFile(file.path) && isDocument(file))
    .map(runnablePart)
    .flatMap((code) => [...captured(code, RUN), ...captured(code, RUN_DIRECTLY)])
    .flatMap((written) => ownPath(written) ?? []);
  return [...new Set(run)].filter((path) => !present.has(nameOf(path)));
};
