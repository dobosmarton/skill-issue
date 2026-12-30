import assert from "node:assert/strict";
import { it } from "vitest";
import type { Assessment } from "../src/core/assessment.ts";
import type { Choice } from "../src/web/api.ts";
import { countKinds, needsHeadline, summarise, wordsFor } from "../src/web/page/words.ts";

const unknown: Assessment = {
  verdict: "unknown",
  headline: "Nothing shows where pdf comes from.",
  details: [],
  problems: ["unknown source"],
  dangers: [],
};

const pdf: Choice = {
  repo: "someone/skills",
  commit: "a".repeat(40),
  folder: "skills/pdf",
  kind: "skill",
  name: "pdf",
  description: null,
  skillCount: 1,
};

const verified: Assessment = { ...unknown, verdict: "verified", isReviewed: true };

it("page: the title names the company that published a skill, and then needs no headline", () => {
  const ofCompany: Assessment = { ...verified, publisher: "Acme" };
  assert.equal(wordsFor(ofCompany).title, "Published by Acme");
  assert.equal(needsHeadline(ofCompany), false);
});

it("page: a private person's skill does what it says, and the headline names the person", () => {
  assert.equal(wordsFor(verified).title, "Does what it says");
  assert.equal(needsHeadline(verified), true);
});

it("page: a mark already names the account, so the headline would only repeat it", () => {
  const text = "Not published by Acme. It comes from the GitHub account someone.";
  const mark = { says: "not published by", company: "Acme", text } as const;
  assert.equal(needsHeadline({ ...verified, mark }), false);
  assert.equal(needsHeadline({ ...unknown, mark }), true);
});

it("page: a company's own skill that does more than it says needs a closer look", () => {
  assert.equal(wordsFor({ ...unknown, publisher: "Acme" }).title, "Take a closer look");
});

it("page: a company's own skill is only called reviewed when it was", () => {
  assert.match(wordsFor(verified).advice, /found nothing serious/);
  assert.match(wordsFor({ ...verified, isReviewed: false }).advice, /could not be reviewed/);
});

it("page: a skill that could not be read says so, together with who published it", () => {
  const unread: Assessment = { ...unknown, publisher: "Acme", isFullyRead: false };
  assert.equal(wordsFor(unread).title, "We could not fully read this skill");
  assert.equal(needsHeadline(unread), true);
});

it("page: skills and plugins are counted apart", () => {
  const plugin: Choice = { ...pdf, kind: "plugin", skillCount: 3 };
  assert.equal(countKinds([pdf, pdf, plugin]), "2 skills and 1 plugin");
});

it.each([
  {
    shows: "only the first sentence",
    of: "Fills PDF forms. Use it when asked.",
    as: "Fills PDF forms.",
  },
  { shows: "a text without a full stop", of: "Fills PDF forms", as: "Fills PDF forms" },
  { shows: "a full stop inside a name", of: "SDK for .NET 9. Use it.", as: "SDK for .NET 9." },
  { shows: "initials", of: "Asks the U.S. Treasury. Use it.", as: "Asks the U.S. Treasury." },
  {
    shows: "abbreviations",
    of: "Edits files, e.g. Word etc. on a Mac! Use it.",
    as: "Edits files, e.g. Word etc. on a Mac!",
  },
  { shows: "sentences without spaces", of: "填写表格。需要时使用。", as: "填写表格。" },
  {
    shows: "a sentence over several lines",
    of: "Fills\n  PDF forms.\nUse it.",
    as: "Fills PDF forms.",
  },
  { shows: "that there is none", of: null, as: "No description" },
  { shows: "that an empty one is none", of: " \n", as: "No description" },
])("page: a list shows $shows", ({ of, as }) => {
  assert.equal(summarise(of), as);
});
