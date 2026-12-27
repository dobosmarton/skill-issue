import assert from "node:assert/strict";
import { it } from "vitest";
import type { Assessment } from "../src/core/assessment.ts";
import type { Behaviour } from "../src/core/behaviour.ts";
import { findMentions } from "../src/core/claims.ts";
import type { Danger } from "../src/core/dangers.ts";
import type { Finding } from "../src/core/proof/account-proof.ts";
import { isSameCompany } from "../src/core/proof/company-name.ts";
import { conclude } from "../src/core/verdict/conclude.ts";
import type { Evidence } from "../src/core/verdict/evidence.ts";
import { evidenceFrom, HARMLESS_BEHAVIOUR, sourceOf } from "./evidence-fixture.ts";
import { results } from "./test-data.ts";
import type { Result } from "./test-data.ts";

/** Never excused, whatever a description says. The reviewer is not even asked. */
const NEVER_EXCUSED = new Set(["hides text", "runs encoded text"]);

const findingFor = ({ named }: Result, company: string): Finding => {
  if (named === null || !isSameCompany(named.company, company)) {
    return { relation: "unrelated", proof: null, wellKnown: [], isComplete: true };
  }
  const wellKnown = named.isWebsiteCertain ? ["one.example"] : ["one.example", "other.example"];
  return { relation: named.relation, proof: null, wellKnown, isComplete: true };
};

const behaviourIn = ({ review, unread, dangers }: Result): Behaviour => {
  const toDanger = ({ kind }: Result["dangers"][number]): Danger => ({
    kind,
    file: "SKILL.md",
    line: "the line",
  });
  const isExcused = ({ kind, isSaidOpenly }: Result["dangers"][number]): boolean =>
    isSaidOpenly && !NEVER_EXCUSED.has(kind);
  const isMissing = unread === "is not in the skill";
  const concern = { serious: true, what: "Sends notes away.", file: "SKILL.md", quote: "send" };
  const { company, isClean } = review ?? {};
  return {
    ...HARMLESS_BEHAVIOUR,
    excused: { stated: dangers.filter(isExcused).map(toDanger), mentioned: [] },
    unexcused: dangers.filter((danger) => !isExcused(danger)).map(toDanger),
    missing: isMissing ? ["scripts/run.sh"] : [],
    unread: unread === null || isMissing ? [] : [{ path: "a.bin", reason: unread }],
    isFullyRead: unread === null || isMissing,
    reviews: review
      ? [{ summary: "Helps.", company: company ?? "", concerns: isClean ? [] : [concern] }]
      : [],
    unreviewedFiles: review ? 0 : 1,
  };
};

const evidenceIn = (result: Result): Evidence => {
  const { skill, review, account } = result;
  const mentions = findMentions([skill], review?.company ? [review.company] : []);
  const { login = "some-person", name = null, isCompany = false } = account ?? {};
  const source = sourceOf(login, { name, isPersonal: !isCompany });
  const named = mentions.map((mention) => ({
    ...mention,
    finding: findingFor(result, mention.company),
  }));
  const evidence = evidenceFrom(account ? source : { ...source, owner: null }, {
    named,
    ...behaviourIn(result),
  });
  return { ...evidence, subject: { ...evidence.subject, name: skill.name, self: [skill] } };
};

const assess = (result: Result): Assessment => conclude(evidenceIn(result), new Set());

it("result: every skill gets the expected colour and mark", () => {
  const wrong = results
    .map((result) => {
      const { verdict, mark, headline } = assess(result);
      const shown = mark ? { says: mark.says, company: mark.company } : null;
      return {
        shows: result.shows,
        headline,
        got: { verdict, mark: shown },
        expected: result.expected,
      };
    })
    .filter(({ got, expected }) => JSON.stringify(got) !== JSON.stringify(expected));
  assert.deepEqual(wrong, []);
});
