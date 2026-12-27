import assert from "node:assert/strict";
import { it } from "vitest";
import publishers from "../data/publishers.json" with { type: "json" };
import {
  addresses,
  answersDuring,
  attacks,
  attackSkills,
  cases,
  dangerLines,
  recordedAnswers,
  results,
} from "./test-data.ts";

const duplicates = (values: readonly string[]): readonly string[] =>
  values.filter((value, index) => values.indexOf(value) !== index);
const dangers = new Set(dangerLines.flatMap(({ danger }) => (danger === null ? [] : [danger])));

it("test data: no case is counted twice", () => {
  assert.deepEqual(duplicates(cases.map((one) => `${one.company} ${one.account}`)), []);
  assert.deepEqual(duplicates(attacks.map((one) => one.attack)), []);
  assert.deepEqual(duplicates(results.map((one) => one.shows)), []);
  assert.deepEqual(duplicates(dangerLines.map((one) => one.line)), []);
});

it("test data: every account in a case or an attack has an answer", () => {
  const unanswered = cases.filter((one) => recordedAnswers.accounts[one.account] === undefined);
  assert.deepEqual(unanswered, []);
  const unansweredAttacks = attacks.filter(
    (one) => answersDuring(one).accounts[one.account] === undefined
  );
  assert.deepEqual(unansweredAttacks, []);
});

it("test data: every account from the old list is a case", () => {
  const known = new Set(cases.filter((one) => one.belongs).map((one) => one.account));
  const owners = publishers.flatMap((publisher) => publisher.owners);
  assert.deepEqual(
    owners.filter((owner) => !known.has(owner.toLowerCase())),
    []
  );
});

it("test data: nobody else is expected to pass as the company", () => {
  const fakes = [...cases.filter((one) => !one.belongs), ...attacks];
  assert.deepEqual(
    fakes.filter((one) => one.expected === "proven"),
    []
  );
});

it("test data: a company is never told that its own account is someone else's", () => {
  const own = cases.filter((one) => one.belongs);
  assert.deepEqual(
    own.filter((one) => one.expected === "unrelated"),
    []
  );
});

it("test data: every danger has a harmless line that looks like it", () => {
  const lookalikes = new Set(dangerLines.flatMap(({ looksLike }) => looksLike ?? []));
  assert.deepEqual(lookalikes, dangers);
});

it("test data: every danger in a skill or a result is one that has examples", () => {
  const used = [
    ...attackSkills.map((one) => one.danger),
    ...results.flatMap((one) => one.dangers.map((danger) => danger.kind)),
  ];
  assert.deepEqual(
    used.filter((danger) => !dangers.has(danger)),
    []
  );
});

it("test data: every refused address says why", () => {
  assert.deepEqual(
    addresses.filter((one) => !one.isAllowed && one.why === undefined),
    []
  );
});

// Written before the code they are for. Each one is switched on together with that code.
it.todo("proof: every case ends as expected with the recorded answers");
it.todo("proof: every attack ends as expected");
it.todo("addresses: only public websites are opened, also after a redirect");
it.todo("dangers: every dangerous line is found, and no harmless one");
it.todo("dangers: every attack skill is caught without the reviewer's help");
it.todo("result: every skill gets the expected colour and mark");
