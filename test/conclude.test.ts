import assert from "node:assert/strict";
import { it } from "vitest";
import type { Assessment } from "../src/core/assessment.ts";
import { conclude } from "../src/core/verdict/conclude.ts";
import type { Evidence, Named } from "../src/core/verdict/evidence.ts";
import { evidenceFrom, sourceOf } from "./evidence-fixture.ts";

const assess = (evidence: Evidence): Assessment => conclude(evidence, new Set());

/** A company that both lists of websites know, and that has nothing to do with the account. */
const strangerTo = (company: string, claim: string | null = null): Named => ({
  company,
  claim,
  finding: { relation: "unrelated", proof: null, wellKnown: [`${company.toLowerCase()}.com`] },
});

const ACME = {
  ...sourceOf("acme", { isPersonal: false }),
  company: { name: "Acme", proof: null },
};

it("result: a false claim is red, whatever else is wrong", () => {
  const named = [strangerTo("Acme", "official Acme skill")];
  const { verdict, headline } = assess(
    evidenceFrom(sourceOf("mallory"), { named, isFullyRead: false, missing: ["scripts/run.sh"] })
  );
  assert.equal(verdict, "blocked");
  assert.equal(headline, "notes says it is from Acme, but it is not.");
});

it("result: somebody who has the company's name is never called a liar", () => {
  const named = [strangerTo("Acme", "author: Acme")];
  assert.equal(assess(evidenceFrom(sourceOf("acme"), { named })).verdict, "unknown");
  const byProfile = sourceOf("someone", { name: "Acme" });
  assert.equal(assess(evidenceFrom(byProfile, { named })).verdict, "unknown");
});

it("result: an account that imitates a company's name is red without any claim", () => {
  const { verdict, headline } = assess(
    evidenceFrom(sourceOf("vercell"), { named: [strangerTo("Vercel")] })
  );
  assert.equal(verdict, "blocked");
  assert.equal(headline, "notes comes from an account that imitates Vercel.");
});

it("result: a person's account that is called like a company is questioned", () => {
  const { verdict, headline } = assess(
    evidenceFrom(sourceOf("getacme"), { named: [strangerTo("Acme")] })
  );
  assert.equal(verdict, "unknown");
  assert.match(headline, /that account belongs to a person, not to Acme/);
});

it("result: without an answer about a company, the skill is questioned", () => {
  const finding = { relation: "unconfirmed", proof: null, wellKnown: null } as const;
  const { verdict, mark } = assess(
    evidenceFrom(sourceOf("someone"), { named: [{ company: "Acme", claim: null, finding }] })
  );
  assert.equal(verdict, "unknown");
  assert.equal(mark?.text, "We could not confirm that this comes from Acme.");
});

it("result: a company vouches only for files that could be compared with its own", () => {
  assert.equal(assess(evidenceFrom(ACME)).publisher, "Acme");
  const unreachable = { ...ACME, comparison: { state: "unreachable" } } as const;
  const { verdict, publisher } = assess(evidenceFrom(unreachable));
  assert.deepEqual({ verdict, publisher }, { verdict: "unknown", publisher: undefined });
});

it("result: the review decides about a company's dangerous commands, if there is one", () => {
  const unexcused = [{ kind: "deletes files", file: "run.sh", line: "rm -rf build" }] as const;
  assert.equal(assess(evidenceFrom(ACME, { unexcused })).verdict, "verified");
  const notReviewed = { unexcused, reviews: [], unreviewedFiles: 1 };
  assert.equal(assess(evidenceFrom(ACME, notReviewed)).verdict, "unknown");
});
