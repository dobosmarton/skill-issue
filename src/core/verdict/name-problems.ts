import type { Mark } from "../assessment.ts";
import { findOtherAuthor, imitates, isCalledLike } from "../claims.ts";
import type { Mention } from "../claims.ts";
import { isSame } from "../comparison.ts";
import { isDisproved } from "../proof/account-proof.ts";
import { isSameCompany, isWordIn, readCompanyName } from "../proof/company-name.ts";
import { loginOf, publisherOf } from "./evidence.ts";
import type { Evidence, Named } from "./evidence.ts";
import { blocked, questioned } from "./problem.ts";
import type { Check, Problem } from "./problem.ts";

/** What naming a company means for a skill. */
type Meaning =
  | "its own name"
  /** No well-known company is called like this, and nobody pretends to be it. */
  | "no company"
  | "about someone else"
  | "false claim"
  | "not confirmed";

const isOwnName = (evidence: Evidence, company: string): boolean => {
  const { account } = evidence.provenance.source?.owner ?? {};
  const names = [loginOf(evidence), account?.name ?? null].filter((name) => name !== null);
  return names.some((name) => isSameCompany(name, company));
};

/**
 * Red needs a claim, one well-known website that both lists agree on, and an account that has
 * nothing to do with it. Somebody can share a company's name without pretending to be it, so an
 * account with that very name is never red.
 */
const readMeaning = (evidence: Evidence, { company, claim, finding }: Named): Meaning => {
  const { relation, wellKnown } = finding;
  const { source } = evidence.provenance;
  const publisher = publisherOf(evidence);
  if (publisher !== null && isSameCompany(publisher.name, company)) return "its own name";
  if (relation === "proven" && source !== null && isSame(source.comparison)) return "its own name";
  if (wellKnown === null) return "not confirmed";
  if (wellKnown.length === 0) {
    return claim === null || isOwnName(evidence, company) ? "no company" : "not confirmed";
  }
  if (relation !== "unrelated") return "not confirmed";
  if (claim === null) return "about someone else";
  const isFalse = isDisproved(finding) && !isOwnName(evidence, company);
  return isFalse ? "false claim" : "not confirmed";
};

const findNamed = (evidence: Evidence, wanted: Meaning): Named | undefined =>
  evidence.named.find((named) => readMeaning(evidence, named) === wanted);

/** Whether an established company published the skill, and the skill is about that company. */
export const isAboutPublisher = (evidence: Evidence): boolean => {
  const publisher = publisherOf(evidence);
  if (publisher === null) return false;
  const company = readCompanyName(publisher.name);
  const isNamed = evidence.subject.self.some(({ name, description, author }) =>
    [name, description, author].some((text) => text !== null && isWordIn(company, text))
  );
  return isNamed || findNamed(evidence, "its own name") !== undefined;
};

const describeSource = (evidence: Evidence): string => {
  const publisher = publisherOf(evidence);
  if (publisher !== null) return `It is published by ${publisher.name}.`;
  const { source } = evidence.provenance;
  const isConfirmed = source !== null && isSame(source.comparison);
  const comes = isConfirmed ? "comes" : "is recorded as coming";
  return `It ${comes} from the GitHub account ${loginOf(evidence)}.`;
};

/** The sentence about a company that did not publish the skill, or may not have. */
export const findMark = (evidence: Evidence): Mark | null => {
  const unconfirmed = findNamed(evidence, "not confirmed");
  const stranger =
    findNamed(evidence, "false claim") ??
    (unconfirmed === undefined ? findNamed(evidence, "about someone else") : undefined);
  if (stranger !== undefined) {
    const { company } = stranger;
    const text = `Not published by ${company}. ${describeSource(evidence)}`;
    return { says: "not published by", company, text };
  }
  if (unconfirmed === undefined) return null;
  const { company } = unconfirmed;
  const text = `We could not confirm that this comes from ${company}.`;
  return { says: "could not confirm", company, text };
};

export const describeFalseClaim = (name: string, { company, claim }: Mention): Problem =>
  blocked(`${name} says it is from ${company}, but it is not.`, [`It says "${claim}".`]);

export const falseClaim: Check = (evidence) => {
  const named = findNamed(evidence, "false claim");
  if (named === undefined) return null;
  return describeFalseClaim(evidence.subject.name, named);
};

/** A real account can be called almost like its company too, so this waits for every answer. */
export const imitation: Check = (evidence) => {
  const login = loginOf(evidence);
  if (login === null || publisherOf(evidence) !== null) return null;
  const imitated = evidence.named.find(
    ({ company, finding }) =>
      finding.isComplete && finding.wellKnown?.length !== 0 && imitates(login, company)
  );
  if (imitated === undefined) return null;
  const { name } = evidence.subject;
  return blocked(`${name} comes from an account that imitates ${imitated.company}.`, [
    `The GitHub account is called "${login}".`,
  ]);
};

export const unconfirmedCompany: Check = (evidence) => {
  const named = findNamed(evidence, "not confirmed");
  if (named === undefined) return null;
  const { company, claim } = named;
  if (claim === null) {
    // Then the unknown source is the problem, and the mark says the rest.
    if (evidence.provenance.source === null) return null;
    return questioned(evidence, `we could not find out whether ${company} is behind it`);
  }
  const headline = `${evidence.subject.name} says it is from ${company}, but that could not be confirmed.`;
  return { verdict: "unknown", headline, summary: headline, details: [`It says "${claim}".`] };
};

/** People may use a company's name for their account, but then it is easily mistaken. */
export const nameOfCompany: Check = (evidence) => {
  const { account } = evidence.provenance.source?.owner ?? {};
  const named = findNamed(evidence, "about someone else");
  if (!account?.isPersonal || named === undefined) return null;
  if (!isCalledLike(account.login, named.company)) return null;
  return questioned(evidence, `that account belongs to a person, not to ${named.company}`);
};

export const otherAuthor: Check = (evidence) => {
  if (publisherOf(evidence) !== null) return null;
  const { account } = evidence.provenance.source?.owner ?? {};
  const publishers = [loginOf(evidence), account?.name ?? null].filter((name) => name !== null);
  const author = findOtherAuthor(evidence.subject.self, publishers, evidence.named);
  return author === null ? null : questioned(evidence, `it names ${author} as its author`);
};
