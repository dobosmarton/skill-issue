// @vitest-environment jsdom
import assert from "node:assert/strict";
import { screen, within } from "@testing-library/react";
import { it } from "vitest";
import type { RecentCheck } from "../src/web/api.ts";
import { timeSince } from "../src/web/page/time-since.ts";
import {
  PDF,
  follow,
  openAfter,
  report,
  seeAddress,
  seeText,
  seeTitle,
  startEveryTestWithAnEmptyPage,
} from "./page-fixture.tsx";

startEveryTestWithAnEmptyPage();

const HOUR = 60 * 60 * 1_000;
const START = "Check a skill before you install it";
const { repo, commit, folder, kind, name } = PDF;
const CHECK: RecentCheck = {
  repo,
  commit,
  folder,
  kind,
  name,
  verdict: "blocked",
  checkedAt: Date.now() - 2 * HOUR,
};

it("recent: the start shows what others checked, with the result and when", async () => {
  const asked = openAfter([CHECK, { ...CHECK, repo: "a/b", verdict: "verified" }], "/");
  const heading = await screen.findByRole("heading", { name: "Recently checked" });
  const section = within(heading.closest("section") ?? assert.fail("it has no section"));
  assert.deepEqual(
    section.getAllByRole("link").map(({ textContent }) => textContent),
    ["pdfsomeone/skillsDon’t install this2 hours ago", "pdfa/bDoes what it says2 hours ago"]
  );
  assert.equal(asked.length, 0);
});

it("recent: an entry opens its report, which leads back to the start", async () => {
  const days = { checkedAt: Date.now() - 50 * HOUR, hasOthers: false };
  const asked = openAfter([CHECK], "/", report(days));
  await seeText("Recently checked");
  follow(/someone\/skills/);
  await seeTitle("Take a closer look");
  await screen.findByText(/Checked 2 days ago\./);
  assert.deepEqual(asked[0]?.values, { repo, commit, folder, kind });
  follow("Choose another skill");
  await seeTitle(START);
  assert.deepEqual(seeAddress(), {});
  assert.equal(asked.length, 1);
});

it.each([
  { when: "nothing was checked", recent: [] },
  { when: "it cannot be read", recent: new Error("offline") },
])("recent: the start works without the list when $when", async ({ recent }) => {
  openAfter(recent, "/");
  await seeTitle(START);
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(screen.queryByText("Recently checked"), null);
});

it.each([
  { elapsed: -5, says: "just now" },
  { elapsed: 59_000, says: "just now" },
  { elapsed: 60_000, says: "1 minute ago" },
  { elapsed: 23.9 * HOUR, says: "23 hours ago" },
  { elapsed: 6.5 * 24 * HOUR, says: "6 days ago" },
])("recent: $elapsed ms ago is called $says", ({ elapsed, says }) => {
  const now = 1_800_000_000_000;
  assert.equal(timeSince(now - elapsed, now), says);
});
