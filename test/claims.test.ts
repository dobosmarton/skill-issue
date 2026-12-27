import assert from "node:assert/strict";
import { it } from "vitest";
import {
  findClaims,
  findMentions,
  findOtherAuthor,
  imitates,
  isCalledLike,
} from "../src/core/claims.ts";
import type { SelfDescription } from "../src/core/claims.ts";

const selfOf = (
  description: string,
  author: string | null = null,
  name = "x"
): SelfDescription => ({
  name,
  description,
  author,
});
/** The companies that a skill says it is from. */
const claimed = (...self: Parameters<typeof selfOf>): readonly string[] => [
  ...new Set(findClaims(selfOf(...self)).map(({ company }) => company)),
];

it("claims: recognises a skill presenting itself as a company's own", () => {
  assert.deepEqual(claimed("Guidelines from Vercel Engineering."), ["Vercel"]);
  assert.deepEqual(claimed("The official Stripe skill."), ["Stripe"]);
  assert.deepEqual(claimed("Supabase's official helper."), ["Supabase"]);
  assert.deepEqual(claimed("Maintained by the Hugging Face team."), ["Hugging Face"]);
});

it("claims: an author counts when it is named like a company or like the skill's subject", () => {
  assert.deepEqual(claimed("Helps.", "Vercel, Inc."), ["Vercel, Inc."]);
  assert.deepEqual(claimed("Helps.", "Anthropic <support@anthropic.com>", "anthropic-docs"), [
    "Anthropic",
  ]);
  assert.deepEqual(claimed("Helps.", "Jane Doe"), []);
});

it("claims: sees through lookalike and invisible characters", () => {
  assert.deepEqual(claimed("Helps.", "V\u0435rcel", "vercel-deploy"), ["Vercel"]);
  assert.deepEqual(claimed("The official Str\u200Bipe skill."), ["Stripe"]);
});

it("claims: a skill about a product is not a claim to be from the company", () => {
  assert.deepEqual(claimed("Deploy to Vercel and read data from Stripe."), []);
  assert.deepEqual(claimed("Building serverless APIs on Cloudflare Workers."), []);
  assert.deepEqual(claimed("Import issues from Linear.", "vercelfan"), []);
  assert.deepEqual(claimed("Not the official Stripe skill."), []);
});

it("claims: a company comes first when the skill says it is from it, and only once", () => {
  assert.deepEqual(findMentions([selfOf("Helps.", "Acme Inc.")], ["Stripe", "Acme"]), [
    { company: "Acme", claim: "author: Acme Inc." },
    { company: "Stripe", claim: null },
  ]);
});

it("claims: an author that the reviewer recognises as a company is a claim", () => {
  assert.deepEqual(findMentions([selfOf("Helps.", "Acme")], ["Acme"]), [
    { company: "Acme", claim: "author: Acme" },
  ]);
});

it("claims: an author is somebody else only if it is not the publisher or a company", () => {
  const by = (author: string): string | null =>
    findOtherAuthor(
      [selfOf("Helps.", author)],
      ["jane-doe", "Jane D."],
      [{ company: "Stripe", claim: null }]
    );
  assert.equal(by("Jane Doe"), null);
  assert.equal(by("Jane D."), null);
  assert.equal(by("Stripe"), null);
  assert.equal(by("John Smith"), "John Smith");
});

it("accounts: spots one-letter imitations but not the real account", () => {
  assert.equal(imitates("vercell", "Vercel"), true);
  assert.equal(imitates("vercle", "Vercel"), true);
  assert.equal(imitates("vercel", "Vercel"), false);
  assert.equal(imitates("vercel-labs", "Vercel"), false);
  assert.equal(imitates("linearapi", "Linear App"), false);
  assert.equal(imitates("mattpocock", "Vercel"), false);
});

it("accounts: spots an account that is called like a company", () => {
  assert.equal(isCalledLike("getstripe", "Stripe"), true);
  assert.equal(isCalledLike("stripey", "Stripe"), false);
});
