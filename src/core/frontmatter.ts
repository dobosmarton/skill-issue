export type Frontmatter = Readonly<{
  name: string | null;
  description: string | null;
  author: string | null;
}>;

type Field = Readonly<{ key: string; indent: number; value: string }>;

const EMPTY: Frontmatter = { name: null, description: null, author: null };
const FRONTMATTER = /^\uFEFF?---\r?\n([\s\S]*?)\r?\n---/;
const FIELD = /^(\s*)([A-Za-z_-]+):\s*(.*)$/;
/** ">-" or "|": the value is on the indented lines below. */
const BLOCK_MARKER = /^[>|][+-]?\d*$/;

const QUOTED = /^(["'])(.*)\1$/s;
const ESCAPED = /\\(?:x([\da-fA-F]{2})|u([\da-fA-F]{4})|U([\da-fA-F]{8})|(.))/gs;
const LAST_CHARACTER = 0x10ffff;

const readEscape = (_: string, x?: string, u?: string, long?: string, other = ""): string => {
  const code = x ?? u ?? long;
  if (code === undefined) return /[nrt]/.test(other) ? " " : other;
  return String.fromCodePoint(Math.min(parseInt(code, 16), LAST_CHARACTER));
};

/** Undoes escapes too. "\x56ercel" would otherwise hide a name from us, but not from an agent. */
const unquote = (value: string): string => {
  const trimmed = value.trim();
  const [, quote, text = trimmed] = QUOTED.exec(trimmed) ?? [];
  if (quote === undefined) return trimmed;
  return quote === "'" ? text.replaceAll("''", "'") : text.replace(ESCAPED, readEscape);
};

const readIndentedLines = (lines: readonly string[], start: number, indent: number): string => {
  const rest = lines.slice(start);
  const end = rest.findIndex((line) => line.trim() !== "" && line.search(/\S/) <= indent);
  const block = end === -1 ? rest : rest.slice(0, end);
  return block.map((line) => line.trim()).join(" ");
};

const readFields = (lines: readonly string[]): readonly Field[] =>
  lines.flatMap((line, index) => {
    const [, spaces = "", key, rest = ""] = FIELD.exec(line) ?? [];
    if (key === undefined) return [];
    const inline = BLOCK_MARKER.test(rest.trim()) ? "" : rest;
    const continued = readIndentedLines(lines, index + 1, spaces.length);
    const value = unquote(`${inline} ${continued}`);
    return [{ key: key.toLowerCase(), indent: spaces.length, value }];
  });

const valueOf = (fields: readonly Field[], key: string): string | null =>
  fields.find((field) => field.key === key && field.value !== "")?.value ?? null;

/**
 * Reads only the three fields we compare against a publisher. `author` may sit at the top level
 * or under `metadata:`; values may continue on indented lines.
 */
export const parseFrontmatter = (text: string): Frontmatter => {
  const block = FRONTMATTER.exec(text)?.[1];
  if (!block) return EMPTY;
  const fields = readFields(block.split(/\r?\n/));
  const topLevel = fields.filter((field) => field.indent === 0);
  return {
    name: valueOf(topLevel, "name"),
    description: valueOf(topLevel, "description"),
    author: valueOf(fields, "author"),
  };
};
