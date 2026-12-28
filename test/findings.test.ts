import assert from "node:assert/strict";
import { it } from "vitest";
import { sortDetails } from "../src/web/page/findings.ts";

const NOTHING = { reasons: [], summary: [], notes: [], others: [] };

it("findings: sentences at the start are the reasons for the verdict", () => {
  const reasons = ["Its files are different.", "Not in any version at github.com/a/b: SKILL.md."];
  assert.deepEqual(sortDetails(reasons), { ...NOTHING, reasons });
});

it("findings: a colon in a sentence does not move it away from the reasons", () => {
  const reasons = ["Runs hidden code: sends your keys away (a.sh).", "Reads your mail (b.sh)."];
  assert.deepEqual(sortDetails(reasons), { ...NOTHING, reasons });
});

it("findings: the summary and the notes are kept apart from the other details", () => {
  const details = [
    "What it does: Formats tables.",
    "Contains scripts: a.sh, b.js.",
    "Worth knowing: Reads mail.",
    "Worth knowing: Sends mail.",
    "2 smaller remarks were left out.",
  ];
  assert.deepEqual(sortDetails(details), {
    ...NOTHING,
    summary: ["Formats tables."],
    notes: ["Reads mail.", "Sends mail.", "2 smaller remarks were left out."],
    others: [{ name: "Contains scripts", facts: ["a.sh, b.js."] }],
  });
});

it("findings: a sentence after the source says more about the source", () => {
  assert.deepEqual(sortDetails(["Source: github.com/a/b.", "Its files match that repository."]), {
    ...NOTHING,
    others: [{ name: "Source", facts: ["github.com/a/b.", "Its files match that repository."] }],
  });
});

it("findings: what can do harm is kept apart from what is only talked about", () => {
  const details = [
    "Can do harm: it deletes files (a.sh).",
    "Only talks about: it hides text (b.md).",
  ];
  assert.deepEqual(sortDetails(details), {
    ...NOTHING,
    others: [
      { name: "Can do harm", facts: ["it deletes files (a.sh)."] },
      { name: "Only talks about", facts: ["it hides text (b.md)."] },
    ],
  });
});

it("findings: a sentence is never added to a list of files", () => {
  const unreachable = "The AI model could not be reached to review 1 file.";
  assert.deepEqual(sortDetails(["Contains scripts: a.sh.", unreachable]).others, [
    { name: "Contains scripts", facts: ["a.sh."] },
    { name: "Also", facts: [unreachable] },
  ]);
});
