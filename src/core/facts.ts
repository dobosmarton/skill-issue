import { isScript } from "./contents.ts";
import type { Contents } from "./contents.ts";
import { hidesText } from "./hidden-text.ts";
import { ENV_FILE, KEY_PLACES } from "./key-places.ts";
import { captured, isDocument, isLockFile, runnablePart } from "./runnable.ts";

/** What can be read directly from the files, without anyone's judgement. */
export type Facts = Readonly<{
  /** Commands Claude Code runs by itself while loading the skill. */
  runsOnLoad: readonly string[];
  scripts: readonly string[];
  /** Internet addresses that appear in scripts or commands. */
  hosts: readonly string[];
  /** Addresses that only appear in the text of its instructions. */
  links: readonly string[];
  /** Places where passwords and keys are kept. */
  secrets: readonly string[];
  /** Files with long encoded data or invisible characters. */
  hidden: readonly string[];
  programs: readonly string[];
}>;

/** "!`command`" and "```!" blocks, which Claude Code runs while loading a skill. */
const RUN_ON_LOAD = /(?:^|[\s(])!`([^`\n]+)`|^```!\s*\n([\s\S]*?)^```/gm;
const ADDRESS = /\b(?:https?|wss?|ftp):\/\/([a-z0-9.-]+\.[a-z]{2,}|\d{1,3}(?:\.\d{1,3}){3})/gi;

const unique = (values: readonly string[]): readonly string[] => [...new Set(values)];

const hostsIn = (text: string): readonly string[] =>
  captured(text, ADDRESS).map((host) => host.toLowerCase());

export const findFacts = ({ texts, programs }: Contents): Facts => {
  const documents = texts.filter(isDocument);
  const code = texts.filter((file) => !isLockFile(file));
  const hosts = unique(code.flatMap((file) => hostsIn(runnablePart(file))));
  const mentioned = unique(documents.flatMap((file) => hostsIn(file.text)));
  return {
    runsOnLoad: unique(
      documents.flatMap((file) => captured(file.text, RUN_ON_LOAD)).map((command) => command.trim())
    ),
    scripts: texts.filter(isScript).map((file) => file.path),
    hosts,
    links: mentioned.filter((host) => !hosts.includes(host)),
    secrets: [...KEY_PLACES, ENV_FILE]
      .filter(({ pattern }) => texts.some((file) => pattern.test(file.text)))
      .map(({ name }) => name),
    hidden: texts.filter(hidesText).map((file) => file.path),
    programs,
  };
};
