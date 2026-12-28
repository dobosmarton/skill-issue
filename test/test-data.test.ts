import assert from "node:assert/strict";
import { it } from "vitest";
import {
  addresses,
  answersDuring,
  attacks,
  attackSkills,
  cases,
  dangerLines,
  harmlessSkills,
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
  assert.deepEqual(duplicates([...attackSkills, ...harmlessSkills].map((one) => one.id)), []);
});

it("test data: every account in a case or an attack has an answer", () => {
  const unanswered = cases.filter((one) => recordedAnswers.accounts[one.account] === undefined);
  assert.deepEqual(unanswered, []);
  const unansweredAttacks = attacks.filter(
    (one) => answersDuring(one).accounts[one.account] === undefined
  );
  assert.deepEqual(unansweredAttacks, []);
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
    ...attackSkills.flatMap((one) => one.danger ?? []),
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
