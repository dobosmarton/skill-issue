import { isScript } from "./contents.ts";
import type { Contents, TextFile } from "./contents.ts";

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

const SECRET_PLACES: readonly Readonly<{ name: string; pattern: RegExp }>[] = [
  { name: "AWS credentials", pattern: /\.aws[\\/](?:credentials|config)\b/ },
  { name: "SSH keys", pattern: /\.ssh\b|\bid_(?:rsa|ed25519)\b/ },
  {
    name: ".env files",
    pattern: /(?<![\w.*])\.env(?!\.(?:example|sample|template))(?:\.\w+)?\b/,
  },
  { name: "saved logins", pattern: /\.netrc\b|\.npmrc\b|\.pypirc\b|\.git-credentials\b/ },
  {
    name: "the macOS keychain",
    pattern:
      /\bsecurity\s+(?:find|dump)-(?:generic|internet)?-?(?:password|keychain)\b|\.keychain(?:-db)?\b/,
  },
  {
    name: "browser passwords and cookies",
    pattern: /\bLogin Data\b|\bcookies\.sqlite\b|\bkey4\.db\b|User Data[\\/]+Default/,
  },
  {
    name: "crypto wallets",
    pattern: /\bwallet\.dat\b|\.electrum\b|Exodus[\\/]|\bseed phrase\b/i,
  },
  { name: "AI account logins", pattern: /\.claude[\\/]\.credentials|\.codex[\\/]auth\.json/ },
];

const LOCK_FILE = /(^|\/)(?:package-lock\.json|[^/]*\.lock)$/;
/** Code fences and inline commands: the parts of a document an agent is likely to run. */
const CODE_IN_DOCUMENT = /```[^\n]*\n([\s\S]*?)```|`([^`\n]+)`/g;
/** "!`command`" and "```!" blocks, which Claude Code runs while loading a skill. */
const RUN_ON_LOAD = /(?:^|[\s(])!`([^`\n]+)`|^```!\s*\n([\s\S]*?)^```/gm;
const ADDRESS = /\b(?:https?|wss?|ftp):\/\/([a-z0-9.-]+\.[a-z]{2,}|\d{1,3}(?:\.\d{1,3}){3})/gi;
const ENCODED = /[A-Za-z0-9+/]{600,}={0,2}|(?:\\x[0-9a-f]{2}){80,}/i;
const INVISIBLE = /[\u200B\u2060-\u2064\u202A-\u202E\u2066-\u2069]|[\u{E0000}-\u{E007F}]/u;

const unique = (values: readonly string[]): readonly string[] => [...new Set(values)];

/** What the first group that took part in each match captured. */
const captured = (text: string, pattern: RegExp): readonly string[] =>
  [...text.matchAll(pattern)].map((match) => match.slice(1).find(Boolean) ?? "");

const isDocument = (file: TextFile): boolean => file.path.endsWith(".md");

const runnablePart = (file: TextFile): string =>
  isDocument(file) && !isScript(file)
    ? captured(file.text, CODE_IN_DOCUMENT).join("\n")
    : file.text;

const hostsIn = (text: string): readonly string[] =>
  captured(text, ADDRESS).map((host) => host.toLowerCase());

export const findFacts = ({ texts, programs }: Contents): Facts => {
  const documents = texts.filter(isDocument);
  const code = texts.filter((file) => !LOCK_FILE.test(file.path));
  const hosts = unique(code.flatMap((file) => hostsIn(runnablePart(file))));
  const mentioned = unique(documents.flatMap((file) => hostsIn(file.text)));
  const isHidden = ({ text }: TextFile): boolean => ENCODED.test(text) || INVISIBLE.test(text);
  return {
    runsOnLoad: unique(
      documents.flatMap((file) => captured(file.text, RUN_ON_LOAD)).map((command) => command.trim())
    ),
    scripts: texts.filter(isScript).map((file) => file.path),
    hosts,
    links: mentioned.filter((host) => !hosts.includes(host)),
    secrets: SECRET_PLACES.filter(({ pattern }) =>
      texts.some((file) => pattern.test(file.text))
    ).map(({ name }) => name),
    hidden: texts.filter(isHidden).map((file) => file.path),
    programs,
  };
};
