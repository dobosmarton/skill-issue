import assert from "node:assert/strict";
import { afterEach, it, vi } from "vitest";
import type { Assessment } from "../src/core/assessment.ts";
import type { Choice, Found, Report } from "../src/web/api.ts";
import { findAnswer } from "../src/web/page/find-answer.ts";
import type { Answer } from "../src/web/page/find-answer.ts";
import { readPlace } from "../src/web/page/place.ts";
import { askFind } from "../src/web/page/questions.ts";
import { countKinds, needsHeadline, titleOf, wordsFor } from "../src/web/page/words.ts";

const unknown: Assessment = {
  verdict: "unknown",
  headline: "Nothing shows where pdf comes from.",
  details: [],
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
const report: Report = { ...pdf, assessment: unknown };

/** Lets the API answer with these bodies, one after the other. */
const answerWith = (...bodies: readonly (Found | Report)[]): void => {
  const waiting = [...bodies];
  vi.stubGlobal("fetch", async () => Response.json(waiting.shift()));
};

const askedFor = async (
  search: string,
  signal = new AbortController().signal
): Promise<string[]> => {
  const shown: Answer[] = [];
  await findAnswer(readPlace(search), (answer) => shown.push(answer), signal);
  return shown.map(titleOf);
};

afterEach(() => {
  vi.unstubAllGlobals();
});

it("page: a link to one skill is checked at once", async () => {
  answerWith({ _tag: "Repository", repo: pdf.repo, choices: [pdf] }, report);
  assert.deepEqual(await askedFor("?link=someone/skills"), [
    "Looking for the skill",
    "Checking pdf",
    "Take a closer look",
  ]);
});

it("page: a link to several skills lets the visitor choose", async () => {
  answerWith({ _tag: "Repository", repo: pdf.repo, choices: [pdf, { ...pdf, name: "docx" }] });
  assert.equal((await askedFor("?link=someone/skills")).at(-1), "Choose a skill");
});

it("page: a link that cannot be checked shows the server's explanation", async () => {
  vi.stubGlobal("fetch", async () => Response.json({ message: "Not a link." }, { status: 422 }));
  assert.equal((await askedFor("?link=hello")).at(-1), "Not checked");
});

it("page: a visitor whom the firewall stops is told to wait", async () => {
  vi.stubGlobal("fetch", async () => new Response("Too Many Requests", { status: 429 }));
  await assert.rejects(askFind("someone/skills", new AbortController().signal), {
    message: "That was a lot of checks. Wait ten minutes and try again.",
  });
});

it("page: a question that was left behind shows no problem", async () => {
  const left = new AbortController();
  vi.stubGlobal("fetch", async () => {
    left.abort();
    throw new Error("aborted");
  });
  assert.deepEqual(await askedFor("?link=someone/skills", left.signal), ["Looking for the skill"]);
});

it("page: the start asks nothing", async () => {
  assert.deepEqual(await askedFor(""), []);
});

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
