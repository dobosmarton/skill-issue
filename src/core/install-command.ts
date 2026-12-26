export type InstallRequest = Readonly<{
  source: string;
  /** Empty means every skill in the source. */
  skills: readonly string[];
}>;

type Words = readonly string[];
type Role = "flag" | "flag value" | "skill" | "argument";

const TOKEN = /"(?:\\.|[^"\\])*"|'[^']*'|&&|\|\||[;|&\n()]|(?:\\.|[^\s"';|&()])+/g;
const SEPARATOR = /^(?:&&|\|\||[;|&\n()])$/;
const INSTALLER = /^(?:.*\/)?(?:skills|add-skill)(?:@[\w.^~-]+)?$/;
const INSTALL_VERBS = new Set(["add", "a", "install", "i", "use"]);
const VALUE_FLAGS = new Set(["-a", "--agent", "--rename"]);
const SKILL_FLAGS = new Set(["-s", "--skill"]);
const INLINE_SKILL = /^(?:-s|--skill)=(.*)$/;
/** The "@name" or "#@name" at the end of "owner/repo@name". */
const SELECTED_SKILL = /#?@(?=[\w.-]+$)/;

const unquote = (token: string): string => token.replace(/^(["'])([\s\S]*)\1$/, "$2");

/** Splits a shell line into simple commands. Good enough to read an install command. */
const splitCommands = (line: string): readonly Words[] => {
  const tokens = line.match(TOKEN) ?? [];
  const ends = tokens.flatMap((token, index) => (SEPARATOR.test(token) ? [index] : []));
  const starts = [0, ...ends.map((end) => end + 1)];
  return starts.map((start, index) => tokens.slice(start, ends[index]).map(unquote));
};

const isFlag = (word: string): boolean => word.startsWith("-");
const looksLikeAddress = (word: string): boolean => /[/.:]/.test(word);

/** What a word means depends on the last flag before it. */
const roleOf = (words: Words, index: number): Role => {
  const word = words[index] ?? "";
  if (isFlag(word)) return "flag";
  const flagIndex = words.findLastIndex((other, at) => at < index && isFlag(other));
  const flag = words[flagIndex] ?? "";
  // "-s one two owner/repo" is ambiguous; an address is never a skill name.
  if (SKILL_FLAGS.has(flag)) return word.includes("/") ? "argument" : "skill";
  return VALUE_FLAGS.has(flag) && flagIndex === index - 1 ? "flag value" : "argument";
};

const parseArguments = (words: Words): InstallRequest | null => {
  const wordsWithRole = (role: Role): Words =>
    words.filter((_, index) => roleOf(words, index) === role);
  const candidates = wordsWithRole("argument");
  const source = candidates.find(looksLikeAddress) ?? candidates[0];
  if (source === undefined) return null;

  const [address = source, selected] = source.split(SELECTED_SKILL);
  const isGitAddress = source.startsWith("git@") && selected === undefined;
  const inline = words.flatMap((word) => INLINE_SKILL.exec(word)?.[1] ?? []);
  const skills = [...inline, ...wordsWithRole("skill"), ...(selected ? [selected] : [])];
  return {
    source: isGitAddress ? source : address,
    skills: skills.filter((name) => name !== "*"),
  };
};

const readInstall = (words: Words): InstallRequest | null => {
  const installer = words.findIndex((word) => INSTALLER.test(word));
  if (installer === -1) return null;
  const rest = words.slice(installer + 1);
  if (words[installer]?.includes("add-skill")) return parseArguments(rest);
  const verb = rest.findIndex((word) => !isFlag(word));
  const isInstall = INSTALL_VERBS.has(rest[verb] ?? "");
  return isInstall ? parseArguments(rest.slice(verb + 1)) : null;
};

/** Finds `npx skills add owner/repo -s name` and its variants inside a shell command. */
export const findInstalls = (line: string): readonly InstallRequest[] =>
  splitCommands(line).flatMap((words) => readInstall(words) ?? []);
