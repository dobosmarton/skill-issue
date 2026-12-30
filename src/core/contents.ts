import { Array as Arr, Effect } from "effect";
import type { FileSystem } from "effect";
import { cutUp } from "./cut-up.ts";
import type { ReadError } from "./errors.ts";
import { isSkillFile } from "./skill-path.ts";

export type TextFile = Readonly<{ path: string; text: string }>;
export type UnreadFile = Readonly<{ path: string; reason: string }>;

export type ReadFiles = Readonly<{
  contents: ReadonlyMap<string, Buffer>;
  /** The files that are not in `contents`. */
  unread: readonly UnreadFile[];
}>;

/** A skill's files, wherever they are: on this computer or in a repository. */
export type FileSource = Readonly<{
  paths: readonly string[];
  /** Asks for the most important files first. */
  read: (paths: readonly string[]) => Effect.Effect<ReadFiles, ReadError, FileSystem.FileSystem>;
  /** Parts of the skill that cannot be read at all. */
  unread: readonly UnreadFile[];
}>;

export type Contents = Readonly<{
  /** Every readable file, whether or not there is room to review it. */
  texts: readonly TextFile[];
  /** The files to review, in parts that each fit in one review. Large files are in pieces. */
  parts: readonly (readonly TextFile[])[];
  /** Files that were read, but that no review has room for. */
  tooLarge: readonly string[];
  /** Compiled programs, recognised by their first bytes. */
  programs: readonly string[];
  /** Files left out of the review, with the reason. These are always reported. */
  unread: readonly UnreadFile[];
  /**
   * False when a file could not be read at all, or when there is nothing to review. The skill can
   * then hold anything. A file that is only too large for a review does not count.
   */
  isFullyRead: boolean;
}>;

type LoadedFile =
  (Readonly<{ kind: "text" }> & TextFile) | Readonly<{ kind: "program" | "binary"; path: string }>;

/** About 40,000 tokens: enough for most skills, small enough to review carefully in seconds. */
const MAX_PART = 160_000;
const PIECES = { length: MAX_PART, overlap: 2_000 };
/** Fills 13 parts or a few more. A longer review would cost too much and take too long. */
const MAX_TOTAL = 2_000_000;

const SCRIPT =
  /\.(?:sh|bash|zsh|fish|ps1|psm1|bat|cmd|py|rb|pl|php|lua|[cm]?[jt]sx?|swift|go|rs|applescript|scpt)$/i;
const MEDIA = /\.(?:png|jpe?g|gif|webp|ico|svg|woff2?|ttf|otf|mp[34]|pdf)$/i;
const CONFIG = /(^|\/)(?:hooks?\.json|plugin\.json|\.mcp\.json|package\.json)$/;
const PACKAGE = /(^|\/)node_modules\//;

/** First bytes of compiled programs, in hexadecimal. */
const PROGRAM_STARTS = [
  "7f454c46", // Linux
  "4d5a", // Windows
  "cffaedfe", // macOS
  "cefaedfe",
  "feedface",
  "feedfacf",
  "cafebabe", // macOS for several processors, and Java
];
const PROGRAM_START_BYTES = 4;
/** Text has no zero bytes; binary files nearly always have one early on. */
const BINARY_SAMPLE_BYTES = 8_000;

export const isScript = ({ path, text }: TextFile): boolean =>
  SCRIPT.test(path) || text.startsWith("#!");

/** Instructions and code come first, so those are what fits when a skill is too large. */
const importance = (path: string): number => {
  if (isSkillFile(path)) return 0;
  if (CONFIG.test(path)) return 1;
  if (SCRIPT.test(path)) return 2;
  return path.endsWith(".md") ? 3 : 4;
};

const byPath = (a: string, b: string): number => (a < b ? -1 : 1);

/** Adds files in the given order for as long as they fit. */
const selectForReview = (texts: readonly TextFile[]): readonly TextFile[] => {
  const [, selected] = Arr.mapAccum(texts, 0, (used, file) => {
    const total = used + file.text.length;
    return total <= MAX_TOTAL ? [total, [file]] : [used, []];
  });
  return selected.flat();
};

const toPieces = ({ path, text }: TextFile): readonly TextFile[] =>
  cutUp(text, PIECES).map((piece) => ({ path, text: piece }));

/** Sorted by path, so a skill and its own scripts are reviewed together where possible. */
const splitIntoParts = (texts: readonly TextFile[]): Contents["parts"] => {
  const sorted = texts.toSorted((a, b) => byPath(a.path, b.path)).flatMap(toPieces);
  const [, placed] = Arr.mapAccum(sorted, { part: 0, used: 0 }, ({ part, used }, file) => {
    const size = file.text.length;
    const next =
      used + size <= MAX_PART ? { part, used: used + size } : { part: part + 1, used: size };
    return [next, { part: next.part, file }];
  });
  const parts = Map.groupBy(placed, ({ part }) => part);
  return [...parts.values()].map((files) => files.map(({ file }) => file));
};

const recognise = (path: string, content: Buffer): LoadedFile => {
  const start = content.toString("hex", 0, PROGRAM_START_BYTES);
  if (PROGRAM_STARTS.some((known) => start.startsWith(known))) return { kind: "program", path };
  if (content.subarray(0, BINARY_SAMPLE_BYTES).includes(0)) return { kind: "binary", path };
  return { kind: "text", path, text: content.toString("utf8") };
};

const reasonNotReviewed = (file: LoadedFile, selected: ReadonlySet<string>): string | null => {
  if (file.kind === "program") return "a compiled program";
  if (file.kind === "binary") return "not text";
  return selected.has(file.path) ? null : "too much text for a review";
};

export const readContents = Effect.fnUntraced(function* (
  source: FileSource
): Effect.fn.Return<Contents, ReadError, FileSystem.FileSystem> {
  const packages = source.paths.filter((path) => PACKAGE.test(path));
  const own = source.paths
    .filter((path) => !PACKAGE.test(path) && !MEDIA.test(path))
    .toSorted((a, b) => importance(a) - importance(b) || byPath(a, b));
  const { contents, unread: unreadable } = yield* source.read(own);
  const loaded = own.flatMap((path): readonly LoadedFile[] => {
    const content = contents.get(path);
    return content === undefined ? [] : [recognise(path, content)];
  });

  const texts = loaded.filter((file) => file.kind === "text");
  const selected = selectForReview(texts);
  const selectedPaths = new Set(selected.map((file) => file.path));
  const unreviewed = loaded.flatMap((file): readonly UnreadFile[] => {
    const reason = reasonNotReviewed(file, selectedPaths);
    return reason === null ? [] : [{ path: file.path, reason }];
  });
  return {
    texts,
    parts: splitIntoParts(selected),
    tooLarge: texts.map((file) => file.path).filter((path) => !selectedPaths.has(path)),
    programs: loaded.filter((file) => file.kind === "program").map((file) => file.path),
    unread: [
      ...(packages.length > 0
        ? [{ path: `${packages.length} files in node_modules`, reason: "downloaded packages" }]
        : []),
      ...source.unread,
      ...unreadable,
      ...unreviewed,
    ],
    isFullyRead: source.unread.length + unreadable.length === 0 && selected.length > 0,
  };
});
