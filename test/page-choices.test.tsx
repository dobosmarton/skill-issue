// @vitest-environment jsdom
import assert from "node:assert/strict";
import { fireEvent, screen } from "@testing-library/react";
import { it } from "vitest";
import type { Choice } from "../src/web/api.ts";
import {
  DOCX,
  LINK,
  PDF,
  follow,
  found,
  foundIn,
  open,
  press,
  report,
  seeAddress,
  seeText,
  seeTitle,
  startEveryTestWithAnEmptyPage,
} from "./page-fixture.tsx";

startEveryTestWithAnEmptyPage();

const VERSION = `https://github.com/${PDF.repo}/tree/${PDF.commit}`;

/** This many skills, each in its own folder inside this one. */
const fill = (folder: string, size: number): readonly Choice[] =>
  Array.from({ length: size }, (_, index) => {
    const name = `${folder || "top"}-${index + 1}`;
    return { ...PDF, folder: folder ? `${folder}/${name}` : name, name };
  });

const seeAll = (selector: string): readonly Element[] => [
  ...document.querySelectorAll(`#answer ${selector}`),
];
const countChoices = (): number => seeAll('[role="listitem"]').length;
const seeFolders = (): readonly (string | null)[] =>
  seeAll("section > h2").map(({ textContent }) => textContent);
const filterBy = (value: string): void => {
  fireEvent.change(screen.getByRole("searchbox"), { target: { value } });
};

it("choices: folders are shown apart, and a large one does not hide the others", async () => {
  open(LINK, found(...fill("many", 21), ...fill("few", 2), ...fill("", 3)));
  await seeTitle("Choose a skill");
  await seeText("someone/skills offers 26 skills. Pick the one you want to check.");
  assert.deepEqual(seeFolders(), ["Directly in someone/skills", "few", "many"]);
  assert.equal(countChoices(), 3 + 2 + 20);
});

it("choices: the rest of a large folder is one click away, with the same filter", async () => {
  const many = fill("many", 30);
  const asked = open(LINK, found(...many, ...fill("few", 2)), foundIn("many", many));
  await seeTitle("Choose a skill");
  filterBy("many-");
  follow("Show all 30 skills in many");
  await screen.findByText(/^The folder many in/);
  assert.deepEqual(seeAddress(), { link: `${VERSION}/many`, filter: "many-" });
  assert.deepEqual(asked[1]?.values, { link: `${VERSION}/many` });
  assert.equal(countChoices(), 30);
});

it("choices: the skills of one folder need no headings, however many there are", async () => {
  open(LINK, found(...fill("skills", 25)));
  await seeTitle("Choose a skill");
  assert.deepEqual(seeFolders(), []);
  assert.equal(countChoices(), 25);
});

it("choices: a linked folder is named, and leads to its repository", async () => {
  const deeper = { ...PDF, folder: "skills/office/xlsx", name: "xlsx" };
  const asked = open(LINK, foundIn("skills", [PDF, deeper]), found(PDF, DOCX, deeper));
  await seeTitle("Choose a skill");
  assert.deepEqual(seeFolders(), ["Directly in skills", "skills/office"]);
  follow("someone/skills");
  await seeText("someone/skills offers 3 skills. Pick the one you want to check.");
  assert.deepEqual(asked[1]?.values, { link: `${VERSION}/` });
});

it("choices: a filter stands in the address and asks nothing", async () => {
  const asked = open(`${LINK}&filter=few`, found(...fill("many", 9), ...fill("few", 2)));
  await seeTitle("Choose a skill");
  assert.deepEqual([seeFolders(), countChoices()], [["few"], 2]);
  filterBy("MANY-3");
  assert.deepEqual([seeFolders(), countChoices()], [["many"], 1]);
  await screen.findByDisplayValue("MANY-3");
  assert.deepEqual(seeAddress(), { link: PDF.repo, filter: "MANY-3" });
  filterBy("nothing");
  await seeText("Nothing matches this filter");
  assert.equal(asked.length, 1);
});

it("choices: asking again starts without the filter, and going back brings it back", async () => {
  const all = [...fill("many", 9), ...fill("few", 2)];
  open(`${LINK}&filter=few`, found(...all), found(...all));
  await seeTitle("Choose a skill");
  press("Check skill");
  await seeTitle("Looking for the skill");
  await seeTitle("Choose a skill");
  assert.equal(countChoices(), 11);
  history.back();
  await screen.findByDisplayValue("few");
  assert.equal(countChoices(), 2);
});

it("choices: a report leads back to the same list, without asking again", async () => {
  const asked = open("/", found(...fill("many", 9), ...fill("few", 2)), report());
  fireEvent.change(await screen.findByRole("textbox"), { target: { value: PDF.repo } });
  press("Check skill");
  await seeTitle("Choose a skill");
  filterBy("few");
  follow(/few-2/);
  await seeTitle("Take a closer look");
  follow("Choose another skill");
  await seeTitle("Choose a skill");
  assert.deepEqual(seeAddress(), { link: PDF.repo, filter: "few" });
  assert.equal(countChoices(), 2);
  assert.equal(asked.length, 2);
});

it("choices: a shared report leads to everything in its repository", async () => {
  const { repo, commit, folder, kind } = PDF;
  const address = `/?${new URLSearchParams({ repo, commit, folder, kind })}`;
  const asked = open(address, report({ hasOthers: true }), found(PDF, DOCX));
  await seeTitle("Take a closer look");
  follow("Choose another skill");
  await seeTitle("Choose a skill");
  assert.deepEqual(asked[1]?.values, { link: `${VERSION}/` });
});

it("choices: the only skill of a repository leads to no other", async () => {
  open(LINK, found(PDF), report({ hasOthers: false }));
  await seeTitle("Take a closer look");
  assert.equal(screen.queryByRole("link", { name: "Choose another skill" }), null);
});

it("choices: a plugin says so, and how many skills it has", async () => {
  const plugin: Choice = { ...PDF, folder: "tools", kind: "plugin", name: "tools", skillCount: 3 };
  open(LINK, found(plugin, { ...plugin, folder: "hooks", skillCount: 0 }));
  await seeTitle("Choose a skill");
  assert.deepEqual(
    seeAll('[data-slot="badge"]').map(({ textContent }) => textContent),
    ["Plugin with 3 skills", "Plugin"]
  );
});
