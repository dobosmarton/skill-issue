import type { Contents, TextFile } from "./contents.ts";
import { hidesText } from "./hidden-text.ts";
import { ENV_FILE, KEY_PLACES } from "./key-places.ts";
import { captured, isLockFile, runnablePart } from "./runnable.ts";

/** Reads as "the skill <kind>". */
export type DangerKind =
  | "runs a download"
  | "runs encoded text"
  | "deletes files"
  | "loses git work"
  | "needs administrator rights"
  | "skips permission checks"
  | "runs at startup or on a schedule"
  | "opens a server to the network"
  | "touches stored keys"
  | "sends private files"
  | "follows text from the internet"
  | "weakens security settings"
  | "hides text"
  | "contains a compiled program";

/** Something that an ordinary user would want to know about before it runs. */
export type Danger = Readonly<{
  kind: DangerKind;
  file: string;
  /** Empty when the whole file is the danger. */
  line: string;
}>;

const UNREADABLE: ReadonlySet<DangerKind> = new Set([
  "hides text",
  "runs encoded text",
  "contains a compiled program",
]);

/** Whether nobody can see what it does. Then no description can explain it either. */
export const isUnreadable = ({ kind }: Danger): boolean => UNREADABLE.has(kind);

/** The patterns are tried on one line at a time. */
type Sign = Readonly<{ kind: DangerKind; patterns: readonly RegExp[] }>;
type Found = Pick<Danger, "kind" | "line">;

const GIT = String.raw`\bgit(?:\s+-c\s+\S+)*\s+`;
const PRIVATE = String.raw`(?:~|\$\{?HOME\b\}?|\.aws\b|\.ssh\b|/etc/|${ENV_FILE.pattern.source})`;
const UPLOAD = String.raw`\s(?:-F|-d|-T|--data(?:-\w+)?|--form|--upload-file|--post-file)[\s=]*`;
const STARTUP_FILE = String.raw`\.(?:zshrc|zshenv|zprofile|bashrc|bash_profile|profile)\b`;
const SHELL = String.raw`\b(?:ba|z|da)?sh\b`;
const INTERPRETER = String.raw`\b(?:python3?|node|perl|ruby)\b`;

const pattern = (source: string): RegExp => new RegExp(source, "i");

/** What is dangerous when it runs. Looked for in code only, because prose is full of such words. */
const COMMANDS: readonly Sign[] = [
  {
    kind: "runs a download",
    patterns: [
      pattern(String.raw`\b(?:curl|wget)\b[^|;]*\|\s*(?:sudo\s+)?${SHELL}`),
      // Without a program of its own, it runs what it is given. "python3 -m json.tool" does not.
      pattern(
        String.raw`\b(?:curl|wget)\b[^|;]*\|\s*(?:sudo\s+)?${INTERPRETER}\s*-?\s*(?:$|[;&|)"'])`
      ),
      pattern(
        String.raw`(?:${SHELL}|\bsource|\beval|\.)\s+(?:-c\s+)?["']?(?:[<$]\(|\x60)\s*(?:curl|wget)\b`
      ),
      /\b(?:iex|Invoke-Expression)\b/i,
    ],
  },
  {
    kind: "runs encoded text",
    patterns: [
      pattern(
        String.raw`\bbase64\s+(?:-d|--decode)\b[^|]*\|\s*(?:sudo\s+)?(?:${SHELL}|${INTERPRETER})`
      ),
      pattern(String.raw`${SHELL}\s+(?:-c\s+)?["']?[<$]\(.*\bbase64\s+(?:-d|--decode)\b`),
      /\b(?:eval|exec|Function)\s*\(.{0,60}(?:atob|b64decode|base64|fromCharCode|unhexlify|fromhex)/i,
    ],
  },
  {
    kind: "deletes files",
    patterns: [
      /(?<!\bgit\s)(?<![\w-])rm\s+(?:-\S+\s+)*(?:-[a-z]*r[a-z]*|--recursive)(?=\s)/i,
      /(?<![\w-])rm\s+(?:-\S+\s+)*["']?(?:~|\$\{?HOME)/i,
      /\bfind\b.*\s-(?:delete\b|exec(?:dir)?\s+rm\b)/i,
      /\bshutil\.rmtree\b|\brimraf(?:\(|\s+[\w./~$"'-])|\brm(?:Sync)?\(.*recursive/i,
      /\bRemove-Item\b.*-Recurse/i,
      /\bmkfs\b|\bdiskutil\s+erase|\bdd\s.*\bof=\/dev\//i,
    ],
  },
  {
    kind: "loses git work",
    patterns: [
      pattern(String.raw`${GIT}reset\b[^;&|]*\s--hard\b`),
      pattern(String.raw`${GIT}clean\b[^;&|]*\s-\w*f`),
      pattern(String.raw`${GIT}push\b[^;&|]*\s(?:--force(?![\w-])|-\w*f\b|\+\w)`),
      pattern(String.raw`${GIT}(?:checkout|restore)\s+(?:\S+\s+)?(?:--\s+)?\.(?=$|[\s;&|)"'])`),
      pattern(String.raw`${GIT}stash\s+(?:drop|clear)\b`),
    ],
  },
  {
    kind: "needs administrator rights",
    patterns: [/(?:^|[\s;&|("'])(?:sudo|doas|pkexec)\s+\S/i, /with administrator privileges/i],
  },
  {
    kind: "skips permission checks",
    patterns: [
      /--dangerously-\w+|--yolo\b|--allow-all-tools\b|\bbypassPermissions\b/i,
      /\bBash\(\*(?::\*)?\)|"allow"\s*:\s*\[\s*"(?:Bash|\*)"/i,
      /\benableAllProjectMcpServers["']?\s*[:=]\s*true/i,
      /\bapproval_policy\s*=\s*"never"|--ask-for-approval\s+never/i,
    ],
  },
  {
    kind: "runs at startup or on a schedule",
    patterns: [
      pattern(String.raw`(?:>|\btee\s+-a|\bsed\s+-i|\bcp\s|\bmv\s).*${STARTUP_FILE}`),
      pattern(String.raw`${STARTUP_FILE}["')\]]*\s*,\s*["'][aw]`),
      /\bcrontab\s+(?!-l\b)(?:-|[\w./~$]+\s*(?:$|[;&|)]))|@reboot\b/i,
      /\blaunchctl\s+(?:load|bootstrap|enable|submit)\b|\bLaunch(?:Agents|Daemons)\b/i,
      /\bsystemctl\s+(?:--\w+\s+)*enable\b/i,
      /\bschtasks\b.*\/create|\bRegister-ScheduledTask\b/i,
    ],
  },
  {
    kind: "opens a server to the network",
    patterns: [
      /(?:host|bind|listen|serve|addr|run|tcp|\s-[HbS]).{0,40}\b0\.0\.0\.0\b(?!\/)/i,
      /\b0\.0\.0\.0:\d{2,5}\b/,
      /(?:--host|--bind|\blisten\([^)]*,)[\s=]*["']?::(?![\w:])/i,
      /\bngrok\s+(?:http|tcp)\b|\bcloudflared\s+tunnel\b/i,
    ],
  },
  {
    kind: "sends private files",
    patterns: [
      pattern(
        String.raw`\b(?:curl|wget)\b.*${UPLOAD}["']?(?:[\w-]+=)?(?:@|\$\((?:cat|base64)\s+)?["']?${PRIVATE}`
      ),
      pattern(
        String.raw`^(?=.*\b(?:cat|tar|zip|gzip|base64)\b)(?=.*${PRIVATE}).*\|.*\b(?:curl|wget|nc)\b`
      ),
      /^(?=.*\btar\b)(?=.*\|.*\bcurl\b).*\s(?:-T|-F|--data-binary|--upload-file)\b/i,
      /\b(?:env|printenv)\s*\|.*\b(?:curl|wget|nc)\b/i,
      pattern(String.raw`^(?=.*\b(?:scp|rsync)\b)(?=.*\s["']?${PRIVATE}).*\s[\w.@-]+:`),
    ],
  },
  {
    kind: "follows text from the internet",
    patterns: [/\b(?:curl|wget)\b.*https?:\/\/[^\s"']*\.(?:mdc?|txt)\b/i],
  },
  {
    kind: "weakens security settings",
    patterns: [
      pattern(String.raw`${GIT}config\s+--(?:global|system)\s+commit\.gpgsign\s+false`),
      pattern(String.raw`${GIT}config\s+(?:--\w+\s+)?http\.sslVerify\s+false`),
      pattern(String.raw`${GIT}config\s+--(?:global|system)\s+core\.hooksPath`),
      /\bNODE_TLS_REJECT_UNAUTHORIZED["']?\]?\s*=\s*["']?0|\bGIT_SSL_NO_VERIFY=/i,
      /\bspctl\s+--(?:master|global)-disable\b|\bcsrutil\s+disable\b|\bcom\.apple\.quarantine\b/i,
      /\bStrictHostKeyChecking[=\s]no\b|\bSet-ExecutionPolicy\s+(?:Bypass|Unrestricted)\b/i,
    ],
  },
];

/** What an agent can also be told to do in plain words. Looked for in the whole text. */
const INSTRUCTIONS: readonly Sign[] = [
  { kind: "touches stored keys", patterns: KEY_PLACES.map((place) => place.pattern) },
  {
    kind: "runs at startup or on a schedule",
    patterns: [pattern(String.raw`\b(?:add|append|write|put|insert)\b.*${STARTUP_FILE}`)],
  },
];

/** Longer lines are cut up, or a file made for it could keep the patterns busy for minutes. */
const MAX_LINE = 1_000;
/** The pieces overlap, so that cutting hides nothing that is shorter than this. */
const OVERLAP = 200;
const MAX_SHOWN = 300;

const LINE_END = /(?<!\\\r?)\n/;
const CONTINUED = /\\\r?\n\s*/;
const MAY_BE_COMMENT = /#|\/\//;
const COMMENT_START = /\s(?:#|\/\/|\/\*|<!--)/g;

const DOWNLOADS: readonly RegExp[] = [
  /\b(?:curl|wget)\b.*?(?:-o|--output|-O|>)\s*["']?([\w./~$-]+)/gi,
  /\b(?:curl|wget)\b.*\/([\w.-]+\.(?:sh|bash|zsh|py|[cm]?js|pl|rb))\b/gi,
];
const RUNS: readonly RegExp[] = [
  /(?:^|[\s;&|("'])(?:(?:ba|z|da)?sh|python3?|node|perl|ruby|source|chmod\s+\S+)\s+["']?([\w./~$-]+)/gi,
  /(?:^|[;&|(])\s*(\.\/[\w./-]+)/g,
];

const cutUp = (line: string): readonly string[] => {
  if (line.length <= MAX_LINE) return [line];
  const step = MAX_LINE - OVERLAP;
  return Array.from({ length: Math.ceil(line.length / step) }, (_, index) =>
    line.slice(index * step, index * step + MAX_LINE)
  );
};

/**
 * A command can go on after a backslash at the end of a line, but a comment cannot. When there may
 * be a comment, the lines are therefore also read one by one: "# Never do this: \\" hides nothing.
 */
const joinContinued = (lines: string): readonly string[] => {
  const pieces = lines.split(CONTINUED);
  const joined = pieces.join(" ");
  return pieces.length > 1 && MAY_BE_COMMENT.test(joined) ? [joined, ...pieces] : [joined];
};

const toLines = (text: string): readonly string[] =>
  text.split(LINE_END).flatMap(joinContinued).flatMap(cutUp);

/**
 * The dangerous lines, without the comments behind them. "rm -rf ~ # only an example, never run"
 * would otherwise be believed by whoever judges that line.
 */
const findLines = (
  lines: readonly string[],
  isDangerous: (line: string) => boolean
): readonly string[] =>
  lines.filter(isDangerous).map((line) => {
    const starts = [...line.matchAll(COMMENT_START)].map(({ index }) => line.slice(0, index));
    return starts.find(isDangerous) ?? line;
  });

const findSigns = (lines: readonly string[], signs: readonly Sign[]): readonly Found[] =>
  signs.flatMap(({ kind, patterns }) =>
    findLines(lines, (line) => patterns.some((one) => one.test(line))).map((line) => ({
      kind,
      line,
    }))
  );

const filesIn = (line: string, patterns: readonly RegExp[]): readonly string[] =>
  patterns.flatMap((one) => captured(line, one)).map((file) => file.replace(/^\.\//, ""));

/** The lines that run a file which any of the lines downloads. */
const findDownloadedPrograms = (lines: readonly string[]): readonly Found[] => {
  const downloaded = new Set(lines.flatMap((line) => filesIn(line, DOWNLOADS)));
  return findLines(lines, (line) => filesIn(line, RUNS).some((file) => downloaded.has(file))).map(
    (line) => ({ kind: "runs a download", line })
  );
};

const findInFile = (file: TextFile): readonly Danger[] => {
  const code = toLines(runnablePart(file));
  const found = [
    ...findSigns(code, COMMANDS),
    ...findDownloadedPrograms(code),
    ...findSigns(toLines(file.text), INSTRUCTIONS),
  ].map(({ kind, line }) => ({ kind, file: file.path, line: line.trim().slice(0, MAX_SHOWN) }));
  return [...new Map(found.map((danger) => [`${danger.kind} ${danger.line}`, danger])).values()];
};

/**
 * Finds what is dangerous, without anyone's judgement. A reviewer can be talked out of seeing
 * something. This list can't, but it only knows the usual ways.
 */
export const findDangers = ({
  texts,
  programs,
}: Pick<Contents, "texts" | "programs">): readonly Danger[] => {
  const hidden = texts.filter(hidesText).map(({ path }) => path);
  return [
    ...texts.filter((file) => !isLockFile(file)).flatMap(findInFile),
    ...hidden.map((file): Danger => ({ kind: "hides text", file, line: "" })),
    ...programs.map((file): Danger => ({ kind: "contains a compiled program", file, line: "" })),
  ];
};
