import { Effect, Option } from "effect";
import type { FileSystem } from "effect";
import type { Accounts } from "./accounts.ts";
import { Approvals } from "./approvals.ts";
import type { Assessment, Origin, Subject, Verdict } from "./assessment.ts";
import { study } from "./behaviour.ts";
import { findClaims, findMentions } from "./claims.ts";
import type { Mention, SelfDescription } from "./claims.ts";
import type { FileSource } from "./contents.ts";
import type { ReadError } from "./errors.ts";
import { AccountProof } from "./proof/account-proof.ts";
import { KnownWebsites } from "./proof/known-websites.ts";
import { trace } from "./provenance.ts";
import type { Provenance } from "./provenance.ts";
import type { Repositories } from "./repositories.ts";
import type { Reviewer } from "./reviewer.ts";
import type { SkillDirectory } from "./skill-directory.ts";
import { readSkillFiles } from "./skill-files.ts";
import { conclude } from "./verdict/conclude.ts";
import type { Named } from "./verdict/evidence.ts";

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

/** What an inspection needs. */
export type InspectionServices =
  | Accounts
  | AccountProof
  | KnownWebsites
  | Repositories
  | Reviewer
  | SkillDirectory
  | FileSystem.FileSystem;
export type CheckServices = InspectionServices | Approvals;
type Checking<A> = Effect.fn.Return<A, ReadError, CheckServices>;

type Inspection = Readonly<{ fingerprint: string; assessment: Assessment }>;

/** What setup decided about something that was installed before skill-issue. */
export type Baseline = Readonly<{ label: string; isAccepted: boolean }>;

const SETUP_CONCURRENCY = 4;
/** Every one of them means more questions to others. The ones that a skill claims come first. */
const MAX_COMPANIES = 3;
const APPROVED: CheckResult = { verdict: "approved", assessment: null };

const lookUp = (
  mentions: readonly Mention[],
  { source }: Provenance
): Effect.Effect<readonly Named[], never, AccountProof> =>
  Effect.forEach(
    mentions.slice(0, MAX_COMPANIES),
    (mention) =>
      AccountProof.pipe(
        Effect.flatMap((proof) => proof.relate(mention.company, source?.owner?.account ?? null)),
        Effect.map((finding): Named => ({ ...mention, finding }))
      ),
    { concurrency: "unbounded" }
  );

/** Finds out who published a skill, and what it does. */
export const inspect = Effect.fnUntraced(function* (
  subject: Subject,
  files: FileSource
): Effect.fn.Return<Assessment, ReadError, InspectionServices> {
  const [provenance, behaviour] = yield* Effect.all([trace(subject), study(subject, files)], {
    concurrency: "unbounded",
  });
  const recognised = behaviour.reviews.map(({ company }) => company).filter(Boolean);
  const named = yield* lookUp(findMentions(subject.self, recognised), provenance);
  const { hosts, links } = behaviour.facts;
  const wellKnownHosts = yield* (yield* KnownWebsites).among([...hosts, ...links]);
  return conclude({ subject, provenance, named, behaviour }, wellKnownHosts);
});

/** Inspects an installed unit. Earlier approvals are not considered. */
export const inspectUnit = Effect.fnUntraced(function* (unit: Unit): Checking<Inspection> {
  const { files, source, fingerprint } = yield* readSkillFiles(unit.path);
  const self = yield* unit.self;
  const skillNames = unit.kind === "plugin" ? [] : self.map((description) => description.name);
  const subject = { name: unit.label, skillNames, self, files, origin: unit.origin };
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
  const isAccepted = (yield* unit.self).every((self) => findClaims(self).length === 0);
  if (isAccepted) {
    const { fingerprint } = yield* readSkillFiles(unit.path);
    yield* (yield* Approvals).approve(fingerprint, unit.label, "existing");
  }
  return { label: unit.label, isAccepted };
});

/**
 * Accepts what was installed before skill-issue, except anything that says it is from a company.
 * Those stay unapproved and get a full check the first time they are used. Nobody is asked about
 * them now, because the first session should not wait for that.
 */
export const acceptInstalled = Effect.fnUntraced(function* (
  units: readonly Unit[]
): Checking<readonly Baseline[]> {
  const own = units.filter((unit) => !unit.managed);
  return yield* Effect.forEach(own, acceptUnit, { concurrency: SETUP_CONCURRENCY });
});
