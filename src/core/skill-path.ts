export const SKILL_FILE = "SKILL.md";

export const isSkillFile = (path: string): boolean =>
  path === SKILL_FILE || path.endsWith(`/${SKILL_FILE}`);

/** The folder a SKILL.md sits in, or "" for the top folder. */
export const skillFolder = (path: string): string => path.replace(/\/?SKILL\.md$/, "");
