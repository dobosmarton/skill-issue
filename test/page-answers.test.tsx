// @vitest-environment jsdom
import assert from "node:assert/strict";
import { fireEvent, screen } from "@testing-library/react";
import { it } from "vitest";
import {
  DOCX,
  LINK,
  PDF,
  follow,
  found,
  open,
  press,
  problem,
  report,
  seeAddress,
  seeText,
  seeTitle,
  startEveryTestWithAnEmptyPage,
} from "./page-fixture.tsx";
import type { Reply } from "./page-fixture.tsx";

startEveryTestWithAnEmptyPage();

it("page: the start asks nothing", async () => {
  const asked = open("/");
  await seeTitle("Check a skill before you install it");
  assert.equal(asked.length, 0);
});

it("page: a link to one skill is checked at once, and every step is shown", async () => {
  const finding = Promise.withResolvers<Response>();
  const checking = Promise.withResolvers<Response>();
  const asked = open(LINK, finding.promise, checking.promise);
  await seeTitle("Looking for the skill");
  finding.resolve(found(PDF));
  await seeTitle("Checking pdf");
  checking.resolve(report());
  await seeTitle("Take a closer look");
  assert.equal(document.title, "Take a closer look | skill-issue");
  const { repo, commit, folder, kind } = PDF;
  assert.deepEqual(
    asked.map(({ path, values }) => [path, values]),
    [
      ["/api/find", { link: "someone/skills" }],
      ["/api/check", { repo, commit, folder, kind }],
    ]
  );
});

it("page: a chosen skill can be shared, and going back asks nothing again", async () => {
  const asked = open(LINK, found(PDF, DOCX), report());
  await seeTitle("Choose a skill");
  follow(/docx/);
  await seeTitle("Take a closer look");
  const { repo, commit, folder, kind } = DOCX;
  const address = seeAddress();
  assert.deepEqual(address, { repo, commit, folder, kind });
  assert.deepEqual(asked[1]?.values, address);
  history.back();
  await seeTitle("Choose a skill");
  assert.equal(document.activeElement?.textContent, "Choose a skill");
  assert.equal(asked.length, 2);
});

it("page: the button asks again, also about the same link", async () => {
  const asked = open(LINK, problem(), found(PDF), report(), found(PDF), report());
  await seeText("Not a link.");
  press("Check skill");
  await seeTitle("Take a closer look");
  press("Check skill");
  await seeTitle("Looking for the skill");
  await seeTitle("Take a closer look");
  assert.equal(asked.length, 5);
});

it("page: the button on a report asks about the link in the field, and nothing else", async () => {
  const { repo, commit, folder, kind } = PDF;
  const address = `/?${new URLSearchParams({ repo, commit, folder, kind })}`;
  const asked = open(address, report(), found(PDF), report());
  await seeTitle("Take a closer look");
  press("Check skill");
  await seeTitle("Looking for the skill");
  await seeTitle("Take a closer look");
  assert.deepEqual(
    asked.map(({ path }) => path),
    ["/api/check", "/api/find", "/api/check"]
  );
});

it("page: a new link in the field is asked about", async () => {
  const asked = open("/", found(PDF, DOCX));
  fireEvent.change(await screen.findByRole("textbox"), { target: { value: " a/b?c=1&d " } });
  press("Check skill");
  await seeTitle("Choose a skill");
  assert.deepEqual(asked[0]?.values, { link: "a/b?c=1&d" });
});

it("page: leaving a place stops its question", async () => {
  const asked = open(LINK, Promise.withResolvers<Response>().promise);
  await seeTitle("Looking for the skill");
  follow("skill-issue");
  await seeTitle("Check a skill before you install it");
  assert.equal(asked[0]?.signal.aborted, true);
});

it("page: a version made of digits stays as it is", async () => {
  const commit = "1234567890".repeat(4);
  const asked = open(`/?repo=someone/skills&commit=${commit}&folder=007&kind=plugin`, report());
  await seeTitle("Take a closer look");
  const values = { repo: PDF.repo, commit, folder: "007", kind: "plugin" };
  assert.deepEqual(asked[0]?.values, values);
});

it("page: what the page does not know in an address is left out", async () => {
  const asked = open(`${LINK}&commit=${PDF.commit}&from=chat`, found(PDF, DOCX));
  await seeTitle("Choose a skill");
  assert.deepEqual([asked[0]?.path, asked[0]?.values], ["/api/find", { link: PDF.repo }]);
});

it.each<Readonly<{ what: string; reply: Reply; says: RegExp }>>([
  { what: "the server's explanation", reply: problem(), says: /Not a link/ },
  {
    what: "to wait when the firewall stops it",
    reply: new Response("Too Many Requests", { status: 429 }),
    says: /Wait ten minutes/,
  },
  {
    what: "to load the page again when the firewall takes it for a bot",
    reply: new Response("Forbidden", { status: 403 }),
    says: /Reload the page/,
  },
  {
    what: "to load the page again when the firewall wants proof",
    reply: new Response("", { status: 429, headers: { "x-vercel-mitigated": "challenge" } }),
    says: /Reload the page/,
  },
  { what: "when there is no connection", reply: new Error("offline"), says: /Check your connec/ },
  { what: "when an answer is unreadable", reply: new Response("<html>"), says: /on our side/ },
])("page: a visitor is told $what", async ({ reply, says }) => {
  const asked = open(LINK, reply);
  await seeTitle("Not checked");
  await screen.findByText(says);
  assert.equal(asked.length, 1);
});

it("page: without a connection it does not wait silently", async () => {
  open("/", new Error("offline"));
  const field = await screen.findByRole("textbox");
  window.dispatchEvent(new Event("offline"));
  fireEvent.change(field, { target: { value: "someone/skills" } });
  press("Check skill");
  await seeText("This website could not be reached. Check your connection and try again.");
  window.dispatchEvent(new Event("online"));
});
