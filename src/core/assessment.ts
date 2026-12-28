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
  /** The names under which it can be listed in a directory of skills. None for a plugin. */
  skillNames: readonly string[];
  self: readonly SelfDescription[];
  files: FileMap;
  origin: Origin;
}>;

export const Verdict = Schema.Literals(["verified", "unknown", "blocked"]);
export type Verdict = typeof Verdict.Type;

/**
 * Says that a company named by the skill did not publish it, or may not have. Shown with every
 * verdict, also when nothing else is wrong.
 */
const Mark = Schema.Struct({
  says: Schema.Literals(["not published by", "could not confirm"]),
  company: Schema.String,
  text: Schema.String,
});
export type Mark = typeof Mark.Type;

export const Assessment = Schema.Struct({
  verdict: Verdict,
  headline: Schema.String,
  details: Schema.Array(Schema.String),
  /** The company that published all of the skill's own files. Absent when that is not proven. */
  publisher: Schema.optionalKey(Schema.String),
  mark: Schema.optionalKey(Mark),
  /** Something dangerous that is no surprise, because the description says it. */
  admission: Schema.optionalKey(Schema.String),
  /** Whether an AI model reviewed what it does. Absent when that was not asked. */
  isReviewed: Schema.optionalKey(Schema.Boolean),
  /** False when some of its files could not be read, so nobody knows all that it does. */
  isFullyRead: Schema.optionalKey(Schema.Boolean),
});
export type Assessment = typeof Assessment.Type;
