import { Effect, Stream } from "effect";
import { ChildProcess } from "effect/process";
import type { ChildProcessSpawner } from "effect/process/ChildProcessSpawner";
import { RepositoryUnavailable } from "./errors.ts";
import type { FileMap } from "./skill-files.ts";

export type GitResult = Readonly<{ ok: boolean; raw: Buffer }>;
export type RunGit<R = never> = (
  args: readonly string[],
  input?: string
) => Effect.Effect<GitResult, RepositoryUnavailable, R>;

const TIMEOUT = "25 seconds";
const NEWLINE = "\n".charCodeAt(0);

/** Never prompts, never runs repository hooks, and ignores the user's git configuration. */
const environment = (): Record<string, string | undefined> => ({
  PATH: process.env["PATH"],
  HOME: process.env["HOME"],
  SystemRoot: process.env["SystemRoot"],
  HTTPS_PROXY: process.env["HTTPS_PROXY"],
  GIT_TERMINAL_PROMPT: "0",
  GIT_CONFIG_GLOBAL: process.platform === "win32" ? "NUL" : "/dev/null",
  GIT_CONFIG_NOSYSTEM: "1",
  // Without this, git silently downloads missing files one by one.
  GIT_NO_LAZY_FETCH: "1",
  LC_ALL: "C",
});

const safetyOptions = (protocol: string): readonly string[] =>
  ["core.hooksPath=/dev/null", "protocol.allow=never", `protocol.${protocol}.allow=always`].flatMap(
    (setting) => ["-c", setting]
  );

/** Runs git for one repository, over the protocol of its address and no other. */
export const gitFor = (slug: string, url: string): RunGit<ChildProcessSpawner> =>
  Effect.fnUntraced(
    function* (args: readonly string[], input?: string) {
      const protocol = url.slice(0, url.indexOf(":"));
      const git = yield* ChildProcess.make("git", [...safetyOptions(protocol), ...args], {
        env: environment(),
        extendEnv: false,
        stdin: input === undefined ? "ignore" : Stream.make(new TextEncoder().encode(input)),
        stderr: "ignore",
      });
      const [raw, code] = yield* Effect.all([Stream.mkUint8Array(git.stdout), git.exitCode], {
        concurrency: 2,
      });
      return { ok: code === 0, raw: Buffer.from(raw) };
    },
    Effect.scoped,
    Effect.timeout(TIMEOUT),
    Effect.mapError((error) => new RepositoryUnavailable({ slug, reason: error.message }))
  );

const pathInside = (folder: string, path: string): string =>
  folder === "" ? path : path.slice(folder.length + 1);

/** Parses `git cat-file --batch` output: a "<id> blob <size>" line, the content, a newline. */
export const parseBatch = (raw: Buffer): ReadonlyMap<string, string> => {
  const texts = new Map<string, string>();
  let offset = 0;
  while (offset < raw.length) {
    const lineEnd = raw.indexOf(NEWLINE, offset);
    if (lineEnd === -1) break;
    const [id = "", type, size] = raw.toString("latin1", offset, lineEnd).split(" ");
    offset = lineEnd + 1;
    if (type !== "blob") continue;
    const end = offset + Number(size);
    texts.set(id, raw.toString("utf8", offset, end));
    offset = end + 1;
  }
  return texts;
};

/** Parses `git ls-tree -r -z` output. */
export const parseTree = (output: string, folder: string): FileMap =>
  new Map(
    output.split("\0").flatMap((entry): readonly [string, string][] => {
      const [, blob, path] = /^\d+ blob ([0-9a-f]{40})\t([\s\S]+)$/.exec(entry) ?? [];
      return blob && path ? [[pathInside(folder, path), blob]] : [];
    })
  );

/** One file version, as it appears in the set returned by `parseHistory`. */
export const fileVersion = (path: string, blob: string): string => `${blob} ${path}`;

/** Parses `git log --raw -z` output into every file version ever published. */
export const parseHistory = (output: string, folder: string): ReadonlySet<string> => {
  const fields = output.split("\0");
  const versions = fields.flatMap((field, index) => {
    const blob = /:\d+ \d+ [0-9a-f]{40} ([0-9a-f]{40}) [A-Z]$/.exec(field)?.[1];
    return blob ? [fileVersion(pathInside(folder, fields[index + 1] ?? ""), blob)] : [];
  });
  return new Set(versions);
};
