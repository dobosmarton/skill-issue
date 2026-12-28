import { createHash } from "node:crypto";
import { dirname, isAbsolute, join, relative, sep } from "node:path";
import { Effect, FileSystem, Option, Ref, Schema } from "effect";
import type { PlatformError } from "effect/PlatformError";
import type { FileSource } from "./contents.ts";
import { UnreadableFiles } from "./errors.ts";
import type { ReadError } from "./errors.ts";
import { SKILL_FILE } from "./skill-path.ts";

/** Path inside the skill → git blob id, so files can be compared with a repository directly. */
export type FileMap = ReadonlyMap<string, string>;

export type SkillFiles = Readonly<{
  files: FileMap;
  source: FileSource;
  /** Changes whenever any file is added, removed, renamed or edited. */
  fingerprint: string;
}>;

type Entry = Readonly<{ path: string; location: string; link: string | null }>;
type HashedEntry = Entry & Readonly<{ blob: string; digest: string; isCompared: boolean }>;
type Walk = Readonly<{ root: string; seen: Ref.Ref<number> }>;

const MAX_FILES = 20_000;
const READ_CONCURRENCY = 32;
const FOLDER_CONCURRENCY = 8;

const FINDER_FILE = /(^|\/)\.DS_Store$/;
const FINDER_MAGIC = Buffer.from([0, 0, 0, 1, 0x42, 0x75, 0x64, 0x31]);
const SESSION_MARKER_FILE = /^\.in_use\/\d+$/;
const SESSION_MARKER = /^\{"pid":\d+,"procStart":"[\w: ]{0,40}"\}\s*$/;

/** Files that macOS and Claude Code drop into skill folders. Matched by content as well as name. */
const isLocalNoise = (path: string, content: Buffer): boolean => {
  if (FINDER_FILE.test(path)) return content.subarray(0, FINDER_MAGIC.length).equals(FINDER_MAGIC);
  return SESSION_MARKER_FILE.test(path) && SESSION_MARKER.test(content.toString("latin1"));
};

const DIRECTORY_PROOF_FILE = ".claude-directory-proof.json";
const Base64 = Schema.String.check(Schema.isPattern(/^[A-Za-z0-9+/]+=*$/));
const DirectoryProof = Schema.fromJsonString(
  Schema.Struct({
    commit: Base64,
    path: Schema.String,
    trees: Schema.Array(Base64),
    links: Schema.Array(Schema.Unknown),
  })
);
const decodeDirectoryProof = Schema.decodeUnknownOption(DirectoryProof, {
  onExcessProperty: "error",
});

/**
 * Claude Code adds this file to plugins from its plugin directory. It is not part of the
 * repository, so it is left out of comparisons, but it still counts towards the fingerprint.
 */
const isDirectoryProof = (path: string, content: Buffer): boolean =>
  path === DIRECTORY_PROOF_FILE && Option.isSome(decodeDirectoryProof(content.toString("utf8")));

const leadsOutside = (path: string): boolean =>
  path === ".." || path.startsWith(`..${sep}`) || isAbsolute(path);

/**
 * Git stores a link as a small file holding the target's path. That form is used for links that
 * stay inside the skill, whose targets are hashed anyway. Links leading outside return null and
 * are followed, so their content is hashed too.
 */
const readInnerLink = Effect.fnUntraced(function* (
  root: string,
  location: string
): Effect.fn.Return<string | null, PlatformError, FileSystem.FileSystem> {
  const fs = yield* FileSystem.FileSystem;
  const target = yield* fs.readLink(location);
  if (isAbsolute(target)) return null;
  const realRoot = yield* fs.realPath(root);
  const realTarget = yield* fs.realPath(join(dirname(location), target));
  return leadsOutside(relative(realRoot, realTarget)) ? null : target;
});

type Listed = Effect.fn.Return<readonly Entry[], ReadError, FileSystem.FileSystem>;

const listEntry = Effect.fnUntraced(function* (
  walk: Walk,
  path: string,
  listedType: FileSystem.File.Type,
  parents: readonly string[]
): Listed {
  const fs = yield* FileSystem.FileSystem;
  const location = join(walk.root, path);
  const isLink = listedType === "SymbolicLink";
  const link = isLink ? yield* readInnerLink(walk.root, location) : null;
  if (link !== null) return [{ path, location, link }];

  const type = isLink ? (yield* fs.stat(location)).type : listedType;
  if (type === "File") return [{ path, location, link: null }];
  if (type === "Directory") return yield* listFolder(walk, path, parents);
  return yield* new UnreadableFiles({ path: location, reason: "it is not a regular file" });
});

/** `parents` holds the real paths above this folder, so links cannot make the walk go in circles. */
const listFolder = Effect.fnUntraced(function* (
  walk: Walk,
  folder: string,
  parents: readonly string[]
): Listed {
  const fs = yield* FileSystem.FileSystem;
  const location = join(walk.root, folder);
  const realPath = yield* fs.realPath(location);
  if (parents.includes(realPath)) return [];

  const entries = yield* fs.readDirectoryEntries(location);
  const seen = yield* Ref.updateAndGet(walk.seen, (count) => count + entries.length);
  if (seen > MAX_FILES) {
    return yield* new UnreadableFiles({ path: walk.root, reason: `more than ${MAX_FILES} files` });
  }
  const found = yield* Effect.forEach(
    entries,
    ({ name, type }) =>
      listEntry(walk, folder === "" ? name : `${folder}/${name}`, type, [...parents, realPath]),
    { concurrency: FOLDER_CONCURRENCY }
  );
  return found.flat();
});

const listSkill = Effect.fnUntraced(function* (root: string): Listed {
  const entries = yield* listFolder({ root, seen: yield* Ref.make(0) }, "", []);
  return entries.toSorted((a, b) => (a.path < b.path ? -1 : 1));
});

/** The id that git gives a file, which follows from its content. */
export const gitBlobId = (content: Buffer): string =>
  createHash("sha1").update(`blob ${content.length}\0`).update(content).digest("hex");

const hashEntry = Effect.fnUntraced(function* (
  entry: Entry
): Effect.fn.Return<readonly HashedEntry[], PlatformError, FileSystem.FileSystem> {
  const { path, location, link } = entry;
  const fs = yield* FileSystem.FileSystem;
  const content = link === null ? Buffer.from(yield* fs.readFile(location)) : Buffer.from(link);
  if (link === null && isLocalNoise(path, content)) return [];
  const contentHash = createHash("sha256").update(content).digest("hex");
  return [
    {
      ...entry,
      blob: gitBlobId(content),
      digest: JSON.stringify([path, link !== null, contentHash]),
      isCompared: !isDirectoryProof(path, content),
    },
  ];
});

/** `locations` maps each path inside the skill to where the file is on this computer. */
const localSource = (locations: ReadonlyMap<string, string>): FileSource => ({
  paths: [...locations.keys()],
  read: Effect.fnUntraced(function* (paths) {
    const fs = yield* FileSystem.FileSystem;
    const contents = yield* Effect.forEach(
      paths,
      (path) => fs.readFile(locations.get(path) ?? path),
      { concurrency: READ_CONCURRENCY }
    );
    return {
      contents: new Map(
        contents.map((content, index) => [paths[index] ?? "", Buffer.from(content)])
      ),
      unread: [],
    };
  }),
  unread: [],
});

/** Reads a skill folder, or a single command file, which is then treated as its SKILL.md. */
export const readSkillFiles = Effect.fnUntraced(
  function* (path: string): Effect.fn.Return<SkillFiles, ReadError, FileSystem.FileSystem> {
    const fs = yield* FileSystem.FileSystem;
    const isCommandFile = (yield* fs.stat(path)).type === "File";
    const entries = isCommandFile
      ? [{ path: SKILL_FILE, location: path, link: null }]
      : yield* listSkill(path);
    const hashed = yield* Effect.forEach(entries, hashEntry, { concurrency: READ_CONCURRENCY });
    const all = hashed.flat();
    const fingerprint = all.reduce((hash, { digest }) => hash.update(digest), createHash("sha256"));
    return {
      files: new Map(all.filter((file) => file.isCompared).map((file) => [file.path, file.blob])),
      source: localSource(new Map(all.map((file) => [file.path, file.location]))),
      fingerprint: fingerprint.digest("hex"),
    };
  },
  (read, path) =>
    read.pipe(
      Effect.catchTag("PlatformError", ({ message }) =>
        Effect.fail(new UnreadableFiles({ path, reason: message }))
      )
    )
);
