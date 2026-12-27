import { isScript } from "./contents.ts";
import type { TextFile } from "./contents.ts";

/** Code fences and inline commands: the parts of a document an agent is likely to run. */
const CODE_IN_DOCUMENT = /```[^\n]*\n([\s\S]*?)```|`([^`\n]+)`/g;

const LOCK_FILE = /(^|\/)(?:package-lock\.json|[^/]*\.lock)$/;

/** Written by a package manager. It names hundreds of packages and addresses, but runs nothing. */
export const isLockFile = ({ path }: TextFile): boolean => LOCK_FILE.test(path);

export const isDocument = (file: TextFile): boolean => file.path.endsWith(".md");

/** What the first group that took part in each match captured. */
export const captured = (text: string, pattern: RegExp): readonly string[] =>
  [...text.matchAll(pattern)].map((match) => match.slice(1).find(Boolean) ?? "");

/** Everything in a script, and only the code in a document. */
export const runnablePart = (file: TextFile): string =>
  isDocument(file) && !isScript(file)
    ? captured(file.text, CODE_IN_DOCUMENT).join("\n")
    : file.text;
