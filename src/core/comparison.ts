import { Effect } from "effect";
import type { Subject } from "./assessment.ts";
import type { Match } from "./closest-version.ts";
import { Repositories } from "./repositories.ts";

/** A skill's files next to the ones in a repository. */
export type Comparison =
  | Readonly<{ state: "same"; commit: string }>
  /** Npm packages that were downloaded after a plugin, because its package.json asks for them. */
  | Readonly<{ state: "same with packages"; commit: string; packageFiles: number }>
  | Readonly<{ state: "different"; different: readonly string[]; identical: number }>
  /** The repository never had the folder that the skill is said to be from. */
  | Readonly<{ state: "not there" }>
  | Readonly<{ state: "unreachable" }>;

const isInPackages = (path: string): boolean => path.startsWith("node_modules/");

const describe = ({ files }: Subject, { commit, different, identical }: Match): Comparison => {
  if (different.length === 0) return { state: "same", commit };
  return files.has("package.json") && different.every(isInPackages)
    ? { state: "same with packages", commit, packageFiles: different.length }
    : { state: "different", different, identical };
};

/** Whether all of the skill's own files were published there. */
export const isSame = ({ state }: Comparison): boolean =>
  state === "same" || state === "same with packages";

/** Compares a skill with every version of a folder that a repository has published. */
export const compareWith = (
  subject: Subject,
  repo: string,
  folder: string
): Effect.Effect<Comparison, never, Repositories> => {
  const { files, origin } = subject;
  const recordedCommit = repo === origin.repo ? origin.commit : null;
  return Repositories.pipe(
    Effect.flatMap((repositories) => repositories.open(repo)),
    Effect.flatMap((repository) => repository.match(files, folder, recordedCommit)),
    Effect.map((match): Comparison =>
      match === null ? { state: "not there" } : describe(subject, match)
    ),
    Effect.orElseSucceed((): Comparison => ({ state: "unreachable" }))
  );
};
