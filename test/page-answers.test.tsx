// @vitest-environment jsdom
import assert from "node:assert/strict";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, it, vi } from "vitest";
import type { Choice, Found, Report } from "../src/web/api.ts";
import { Page } from "../src/web/page/page.tsx";

type Reply = Response | Error | Promise<Response>;
type Asked = Readonly<{ path: string; values: Record<string, string>; signal: AbortSignal }>;

const PDF: Choice = {
  repo: "someone/skills",
  commit: "a".repeat(40),
  folder: "skills/pdf",
  kind: "skill",
  name: "pdf",
  description: null,
  skillCount: 1,
};
const DOCX: Choice = { ...PDF, folder: "skills/docx", name: "docx" };
const LINK = "/?link=someone/skills";

const found = (...choices: readonly Choice[]): Response => {
  const body: Found = { _tag: "Repository", repo: PDF.repo, choices };
  return Response.json(body);
};
const report = (): Response => {
  const assessment = { verdict: "unknown", headline: "", details: [] } as const;
  const body: Report = { ...PDF, assessment };
  return Response.json(body);
};
const problem = (): Response => Response.json({ message: "Not a link." }, { status: 422 });

/** Opens the page while the API gives these replies, one after the other. */
const open = (address: string, ...replies: readonly Reply[]): readonly Asked[] => {
  const asked: Asked[] = [];
  vi.stubGlobal("fetch", async (address: string, { signal }: { signal: AbortSignal }) => {
    const { pathname, searchParams } = new URL(address, "https://skill-issue.example");
    const reply = replies[asked.length] ?? new Error("nothing more should be asked");
    asked.push({ path: pathname, values: Object.fromEntries(searchParams), signal });
    if (reply instanceof Error) throw reply;
    return reply;
  });
  history.replaceState(null, "", address);
  render(<Page />);
  return asked;
};

const seeTitle = async (name: string): Promise<void> => {
  await screen.findByRole("heading", { level: 1, name });
};
const seeText = async (text: string): Promise<void> => {
  await screen.findByText(text);
};
const press = (name: string): void => {
  fireEvent.click(screen.getByRole("button", { name }));
};

beforeEach(() => {
  vi.stubGlobal("scrollTo", vi.fn());
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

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
  fireEvent.click(screen.getByRole("link", { name: /docx/ }));
  await seeTitle("Take a closer look");
  const { repo, commit, folder, kind } = DOCX;
  const address = Object.fromEntries(new URLSearchParams(location.search));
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
  fireEvent.click(screen.getByRole("link", { name: "skill-issue" }));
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
