import { Schema } from "effect";
import type { SelfDescription } from "./claims.ts";
import type { FileMap } from "./skill-files.ts";

/** Where the installer says a skill came from. It is a lead to check, never proof. */
export type Origin = Readonly<{
  repo: string | null;
  folder: string | null;
  commit: string | null;
  /** Shown to the user when there is no repository, e.g. "a local folder". */
  label: string;
}>;

/** A skill whose publisher is to be found out. */
export type Subject = Readonly<{
  name: string;
  /** Names to look up among official skills. */
  aliases: readonly string[];
  self: readonly SelfDescription[];
  files: FileMap;
  origin: Origin;
}>;

export const Verdict = Schema.Literals(["verified", "unknown", "blocked"]);
export type Verdict = typeof Verdict.Type;

export const Assessment = Schema.Struct({
  verdict: Verdict,
  headline: Schema.String,
  details: Schema.Array(Schema.String),
  /** The company that published all of the skill's own files. Absent when that is not proven. */
  publisher: Schema.optionalKey(Schema.String),
  /** The company in the skill's name, when someone else is known to have published it. */
  notPublishedBy: Schema.optionalKey(Schema.String),
  /** Whether Claude reviewed what it does. Absent when that was not asked. */
  isReviewed: Schema.optionalKey(Schema.Boolean),
  /** False when some of its files could not be read, so nobody knows all that it does. */
  isFullyRead: Schema.optionalKey(Schema.Boolean),
});
export type Assessment = typeof Assessment.Type;
