import type { Subject } from "../assessment.ts";
import type { Behaviour } from "../behaviour.ts";
import type { Mention } from "../claims.ts";
import { isSame } from "../comparison.ts";
import type { Finding } from "../proof/account-proof.ts";
import { readCompany } from "../provenance.ts";
import type { Company, Provenance } from "../provenance.ts";
import { ownerOf } from "../source.ts";

/** A company that the skill names, and what the account it comes from has to do with it. */
export type Named = Mention & Readonly<{ finding: Finding }>;

/** Everything that was found out about a skill. */
export type Evidence = Readonly<{
  subject: Pick<Subject, "name" | "self" | "origin">;
  provenance: Provenance;
  named: readonly Named[];
  behaviour: Behaviour;
}>;

/** The established company that published all of the skill's own files. */
export const publisherOf = ({ provenance: { source }, named }: Evidence): Company | null => {
  if (source === null || !isSame(source.comparison)) return null;
  if (source.company !== null || source.owner === null) return source.company;
  const { account } = source.owner;
  return (
    named
      .map(({ company, finding }) => readCompany(account, company, finding))
      .find((company) => company !== null) ?? null
  );
};

/** The account that the skill comes from. GitHub is not needed to know what it is called. */
export const loginOf = ({ provenance: { source } }: Evidence): string | null =>
  source === null ? null : (source.owner?.account.login ?? ownerOf(source.repo));

/** Says who published a skill, as the first part of a sentence. */
export const introduce = (evidence: Evidence): string => {
  const { name } = evidence.subject;
  const { source } = evidence.provenance;
  if (source === null) return `Nothing shows where ${name} comes from`;
  const place = `github.com/${source.repo}`;
  if (!isSame(source.comparison)) {
    return `${name} is recorded as coming from ${source.company?.name ?? place}`;
  }
  const publisher = publisherOf(evidence);
  if (publisher !== null) return `${name} is published by ${publisher.name}`;
  return source.owner === null
    ? `${name} comes from ${place}`
    : `${name} is published by the GitHub account ${source.owner.account.login}`;
};
