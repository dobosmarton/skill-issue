import { Effect, Option } from "effect";
import type { FileSystem } from "effect";
import type { Accounts } from "./accounts.ts";
import { Approvals } from "./approvals.ts";
import { assess } from "./assess.ts";
import type { Assessment, Origin, Subject, Verdict } from "./assessment.ts";
import { addBehaviour } from "./behaviour.ts";
import { findClaims } from "./claims.ts";
import type { SelfDescription } from "./claims.ts";
import type { FileSource } from "./contents.ts";
import type { ReadError } from "./errors.ts";
import { publisherOfRepo, Registry } from "./registry.ts";
import type { Repositories } from "./repositories.ts";
import type { Reviewer } from "./reviewer.ts";
import { readSkillFiles } from "./skill-files.ts";

/**
 * The thing that gets checked and approved as a whole. A plugin is one unit, because its skills
 * can run any file in the plugin.
 */
export type Unit = Readonly<{
  kind: "skill" | "plugin" | "command";
  /** What the user types to approve it. */
  label: string;
  path: string;
  origin: Origin;
  /** What it says about who made it. Read only when a check needs it. */
  self: Effect.Effect<readonly SelfDescription[], never, FileSystem.FileSystem>;
  /** True when an administrator or the user's Claude account put it there. */
  managed: boolean;
}>;

/** The assessment is null for a unit that was approved before. */
export type CheckResult = Readonly<{
  verdict: Verdict | "approved";
  assessment: Assessment | null;
}>;

export type CheckServices =
  Accounts | Approvals | Registry | Repositories | Reviewer | FileSystem.FileSystem;
type Checking<A> = Effect.fn.Return<A, ReadError, CheckServices>;

type Inspection = Readonly<{ fingerprint: string; assessment: Assessment }>;

/** What setup decided about something that was installed before skill-issue. */
export type Baseline = Readonly<{ label: string; isAccepted: boolean; isFromCompany: boolean }>;

const SETUP_CONCURRENCY = 4;
const APPROVED: CheckResult = { verdict: "approved", assessment: null };

/** Finds out who published a skill, and what it does. */
export const inspect = Effect.fnUntraced(function* (
  subject: Subject,
  source: FileSource
): Effect.fn.Return<Assessment, ReadError, Exclude<CheckServices, Approvals>> {
  const published = yield* assess(subject);
  return yield* addBehaviour(published, { name: subject.name, source, self: subject.self });
});

/** Inspects an installed unit. Earlier approvals are not considered. */
export const inspectUnit = Effect.fnUntraced(function* (unit: Unit): Checking<Inspection> {
  const { files, source, fingerprint } = yield* readSkillFiles(unit.path);
  const self = yield* unit.self;
  const aliases = unit.kind === "plugin" ? [] : self.map((description) => description.name);
  const subject = { name: unit.label, aliases, self, files, origin: unit.origin };
  return { fingerprint, assessment: yield* inspect(subject, source) };
});

/** Checks an installed unit. Only the first check of a given version needs the network. */
export const checkUnit = Effect.fnUntraced(function* (unit: Unit): Checking<CheckResult> {
  if (unit.managed) return APPROVED;
  const approvals = yield* Approvals;
  const { fingerprint } = yield* readSkillFiles(unit.path);
  if (yield* approvals.isApproved(fingerprint, unit.path)) return APPROVED;

  const remembered = yield* approvals.lastResult(fingerprint);
  if (Option.isSome(remembered)) {
    return { verdict: remembered.value.verdict, assessment: remembered.value };
  }

  // The files may have changed since the first fingerprint, so the inspected one is recorded.
  const { assessment, fingerprint: inspected } = yield* inspectUnit(unit);
  // Without a review, a company's skill may run, but the review is tried again later.
  yield* assessment.verdict === "verified" && assessment.isReviewed
    ? approvals.approve(inspected, unit.label, "verified")
    : approvals.saveResult(inspected, assessment);
  return { verdict: assessment.verdict, assessment };
});

const acceptUnit = Effect.fnUntraced(function* (unit: Unit): Checking<Baseline> {
  const registry = yield* Registry;
  const publisher = publisherOfRepo(registry, unit.origin.repo);
  const claims = (yield* unit.self).flatMap((self) => findClaims(registry, self));
  const isAccepted = claims.every((claim) => claim.publisher === publisher);
  if (isAccepted) {
    const { fingerprint } = yield* readSkillFiles(unit.path);
    yield* (yield* Approvals).approve(fingerprint, unit.label, "existing");
  }
  return { label: unit.label, isAccepted, isFromCompany: publisher !== null };
});

/**
 * Accepts what was installed before skill-issue, except anything that names a company its source
 * does not support. Those stay unapproved and get a full check the first time they are used.
 */
export const acceptInstalled = Effect.fnUntraced(function* (
  units: readonly Unit[]
): Checking<readonly Baseline[]> {
  const own = units.filter((unit) => !unit.managed);
  return yield* Effect.forEach(own, acceptUnit, { concurrency: SETUP_CONCURRENCY });
});
