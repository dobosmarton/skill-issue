export const SKILL_FILE = "SKILL.md";

/** In any case, because on most Macs and on Windows "skill.md" opens as SKILL.md too. */
const ANY_SKILL_FILE = /(?:^|\/)skill\.md$/i;

export const isSkillFile = (path: string): boolean => ANY_SKILL_FILE.test(path);

/** The folder a SKILL.md sits in, or "" for the top folder. */
export const skillFolder = (path: string): string => path.replace(ANY_SKILL_FILE, "");

/** Whether a path in a repository is a folder itself or lies in it. "" is the whole repository. */
export const isInside = (path: string, folder: string): boolean =>
  folder === "" || path === folder || path.startsWith(`${folder}/`);
