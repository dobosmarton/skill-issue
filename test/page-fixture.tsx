import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, vi } from "vitest";
import type { Assessment } from "../src/core/assessment.ts";
import type { Choice, EarlierCheck, Found, Report } from "../src/web/api.ts";
import { Page } from "../src/web/page/page.tsx";

export type Reply = Response | Error | Promise<Response>;
type Asked = Readonly<{ path: string; values: Record<string, string>; signal: AbortSignal }>;

export const PDF: Choice = {
  repo: "someone/skills",
  commit: "a".repeat(40),
  folder: "skills/pdf",
  kind: "skill",
  name: "pdf",
  description: null,
  skillCount: 1,
};
export const DOCX: Choice = { ...PDF, folder: "skills/docx", name: "docx" };
export const LINK = "/?link=someone/skills";

export const foundIn = (folder: string, choices: readonly Choice[]): Response => {
  const { repo, commit } = PDF;
  const body: Found = { _tag: "Repository", repo, commit, folder, choices };
  return Response.json(body);
};
export const found = (...choices: readonly Choice[]): Response => foundIn("", choices);
export const report = (known: Partial<Report> = {}): Response => {
  const assessment: Assessment = {
    verdict: "unknown",
    headline: "",
    details: [],
    problems: [],
    dangers: [],
  };
  const body: Report = { ...PDF, assessment, checkedOn: "2026-12-29", hasOthers: true, ...known };
  return Response.json(body);
};
export const problem = (): Response => Response.json({ message: "Not a link." }, { status: 422 });

/**
 * Opens the page while the API gives these replies, one after the other. `earlier` is what others
 * checked. The page asks for that by itself, so it is not among what was asked.
 */
export const openAfter = (
  earlier: readonly EarlierCheck[] | Error,
  address: string,
  ...replies: readonly Reply[]
): readonly Asked[] => {
  const asked: Asked[] = [];
  vi.stubGlobal("fetch", async (address: string, { signal }: { signal: AbortSignal }) => {
    const { pathname, searchParams } = new URL(address, "https://skill-issue.example");
    if (pathname === "/api/earlier") {
      if (earlier instanceof Error) throw earlier;
      return Response.json(earlier);
    }
    const reply = replies[asked.length] ?? new Error("nothing more should be asked");
    asked.push({ path: pathname, values: Object.fromEntries(searchParams), signal });
    if (reply instanceof Error) throw reply;
    return reply;
  });
  history.replaceState(null, "", address);
  render(<Page />);
  return asked;
};

export const open = (address: string, ...replies: readonly Reply[]): readonly Asked[] =>
  openAfter([], address, ...replies);

export const seeTitle = async (name: string): Promise<void> => {
  await screen.findByRole("heading", { level: 1, name });
};
export const seeText = async (text: string): Promise<void> => {
  await screen.findByText(text);
};
export const press = (name: string): void => {
  fireEvent.click(screen.getByRole("button", { name }));
};
export const follow = (name: string | RegExp): void => {
  fireEvent.click(screen.getByRole("link", { name }));
};
export const seeAddress = (): Record<string, string> =>
  Object.fromEntries(new URLSearchParams(location.search));

export const startEveryTestWithAnEmptyPage = (): void => {
  beforeEach(() => {
    vi.stubGlobal("scrollTo", vi.fn());
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });
};
