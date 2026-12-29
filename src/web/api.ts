import { Schema } from "effect";
import { HttpApi, HttpApiEndpoint, HttpApiGroup, HttpApiSchema } from "effect/http-api";
import { Assessment, Verdict } from "../core/assessment.ts";
import { Day } from "./day.ts";

const Kind = Schema.Literals(["skill", "plugin"]);
const Commit = Schema.String.check(Schema.isPattern(/^[0-9a-f]{40}$/));
const Description = Schema.NullOr(Schema.String);

/** A folder in exactly one version of a repository. "" is the whole repository. */
const Source = Schema.Struct({ repo: Schema.String, commit: Commit, folder: Schema.String });
export type Source = typeof Source.Type;

/** Exactly one version of one skill or plugin. */
export const Target = Schema.Struct({ ...Source.fields, kind: Kind });
export type Target = typeof Target.Type;

const Choice = Schema.Struct({
  ...Target.fields,
  name: Schema.String,
  description: Description,
  /** How many skills a plugin has. 1 for a skill. */
  skillCount: Schema.Number,
});
export type Choice = typeof Choice.Type;

/** The folder that a link leads to, and the skills in it. */
const FoundRepository = Schema.TaggedStruct("Repository", {
  ...Source.fields,
  choices: Schema.Array(Choice),
});
export type FoundRepository = typeof FoundRepository.Type;

/** What a link leads to: skills to choose from, or a website that can be judged by its name. */
export const Found = Schema.Union([
  FoundRepository,
  Schema.TaggedStruct("Website", { assessment: Assessment }),
]);
export type Found = typeof Found.Type;

export const Report = Schema.Struct({
  ...Target.fields,
  name: Schema.String,
  /** What it says about itself. */
  description: Description,
  assessment: Assessment,
  /** The exact time would tell visitors what others just checked. */
  checkedOn: Day,
  /** Whether its repository offers anything else to choose from. */
  hasOthers: Schema.Boolean,
});
export type Report = typeof Report.Type;

/** A report in short, for the list that everyone sees. It does not say when the check was made. */
export const EarlierCheck = Schema.Struct({
  ...Target.fields,
  name: Schema.String,
  verdict: Verdict,
});
export type EarlierCheck = typeof EarlierCheck.Type;

/** A link that cannot be checked. The message says what the user can do. */
export class LinkProblem extends Schema.TaggedError<LinkProblem>()(
  "LinkProblem",
  { message: Schema.String },
  { httpApiStatus: 422 }
) {}

export class TooManyChecks extends Schema.TaggedError<TooManyChecks>()(
  "TooManyChecks",
  { message: Schema.String },
  { httpApiStatus: 429 }
) {}

export class ChecksApi extends HttpApiGroup.make("checks", { topLevel: true })
  .add(
    HttpApiEndpoint.get("health", "/health", { success: HttpApiSchema.NoContent }),
    HttpApiEndpoint.get("find", "/find", {
      query: { link: Schema.String },
      success: Found,
      error: [LinkProblem, TooManyChecks],
    }),
    HttpApiEndpoint.get("check", "/check", {
      query: Target.fields,
      success: Report,
      error: [LinkProblem, TooManyChecks],
    }),
    HttpApiEndpoint.get("earlier", "/earlier", { success: Schema.Array(EarlierCheck) })
  )
  .prefix("/api") {}

export class Api extends HttpApi.make("skill-issue").add(ChecksApi) {}
