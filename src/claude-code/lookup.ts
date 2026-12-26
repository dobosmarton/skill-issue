import { Effect, FileSystem } from "effect";

/** Looks at files that may well not exist. Anything missing counts as empty, never as an error. */
export type Lookup<A> = Effect.Effect<A, never, FileSystem.FileSystem>;

const hasType = (path: string, type: FileSystem.File.Type): Lookup<boolean> =>
  FileSystem.FileSystem.pipe(
    Effect.flatMap((fs) => fs.stat(path)),
    Effect.map((info) => info.type === type),
    Effect.orElseSucceed(() => false)
  );

export const isFile = (path: string): Lookup<boolean> => hasType(path, "File");

export const isDirectory = (path: string): Lookup<boolean> => hasType(path, "Directory");

export const namesIn = (dir: string): Lookup<readonly string[]> =>
  FileSystem.FileSystem.pipe(
    Effect.flatMap((fs) => fs.readDirectory(dir)),
    Effect.orElseSucceed(() => [])
  );

export const textOf = (path: string): Lookup<string> =>
  FileSystem.FileSystem.pipe(
    Effect.flatMap((fs) => fs.readFileString(path)),
    Effect.orElseSucceed(() => "")
  );
