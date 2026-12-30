import { Schema } from "effect";
import type { SelfDescription } from "./claims.ts";
import { DangerKind } from "./danger-kind.ts";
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

/** Every reason why a skill can fail to be green. */
export const ProblemKind = Schema.Literals([
  "edited original",
  "changed copy",
  "false claim",
  "imitation",
  "serious concern",
  "unconfirmed concern",
  "unread files",
  "too large",
  "unknown source",
  "unconfirmed source",
  "downloaded packages",
  "unconfirmed company",
  "name of a company",
  "unreadable code",
  "missing programs",
  "undescribed danger",
  "no description",
  "other author",
  "no review",
  "version from a fork",
]);
export type ProblemKind = typeof ProblemKind.Type;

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
  /** The same reasons without any text that comes from the skill. The most important one is first. */
  problems: Schema.Array(ProblemKind),
  /** What it can do that is dangerous, also when its description says so. */
  dangers: Schema.Array(DangerKind),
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
