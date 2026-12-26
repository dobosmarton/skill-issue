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

const unquote = (value: string): string => value.trim().replace(/^(["'])(.*)\1$/s, "$2");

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
