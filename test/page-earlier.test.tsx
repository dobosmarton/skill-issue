// @vitest-environment jsdom
import assert from "node:assert/strict";
import { screen, within } from "@testing-library/react";
import { it } from "vitest";
import type { EarlierCheck } from "../src/web/api.ts";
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

const START = "Check a skill before you install it";
const { repo, commit, folder, kind, name } = PDF;
const CHECK: EarlierCheck = { repo, commit, folder, kind, name, verdict: "blocked" };

it("earlier: the start shows what others checked, with the result", async () => {
  const asked = openAfter([CHECK, { ...CHECK, repo: "a/b", verdict: "verified" }], "/");
  const heading = await screen.findByRole("heading", { name: "Checked earlier" });
  const section = within(heading.closest("section") ?? assert.fail("it has no section"));
  assert.deepEqual(
    section.getAllByRole("link").map(({ textContent }) => textContent),
    ["pdfsomeone/skillsDon’t install this", "pdfa/bDoes what it says"]
  );
  assert.equal(asked.length, 0);
});

it("earlier: an entry opens its report, which leads back to the start", async () => {
  const asked = openAfter([CHECK], "/", report({ checkedOn: "2026-12-01", hasOthers: false }));
  await seeText("Checked earlier");
  follow(/someone\/skills/);
  await seeTitle("Take a closer look");
  await seeText("1 December 2026");
  assert.deepEqual(asked[0]?.values, { repo, commit, folder, kind });
  follow("Choose another skill");
  await seeTitle(START);
  assert.deepEqual(seeAddress(), {});
  assert.equal(asked.length, 1);
});

it.each([
  { when: "nothing was checked", earlier: [] },
  { when: "it cannot be read", earlier: new Error("offline") },
])("earlier: the start works without the list when $when", async ({ earlier }) => {
  openAfter(earlier, "/");
  await seeTitle(START);
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(screen.queryByText("Checked earlier"), null);
});
