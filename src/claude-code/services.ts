import { Context } from "effect";
import type { Effect } from "effect";
import type { CheckServices } from "../core/checker.ts";
import type { ReadError } from "../core/errors.ts";
import type { InstalledSkills } from "./installed-skills.ts";

/** The folder with the user's approvals, which the agent must not touch. */
export class DataDir extends Context.Service<DataDir, string>()(
  "skill-issue/claude-code/DataDir"
) {}

export type Services = CheckServices | InstalledSkills | DataDir;

/** The return type of a generator that handles part of a hook event. */
export type Handling<A> = Effect.fn.Return<A, ReadError, Services>;
export type Handled<A> = Effect.Effect<A, ReadError, Services>;
