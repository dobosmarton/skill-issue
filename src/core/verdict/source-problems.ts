import { isSame } from "../comparison.ts";
import { listSome } from "../wording.ts";
import { publisherOf } from "./evidence.ts";
import { blocked, questioned } from "./problem.ts";
import type { Check } from "./problem.ts";

/** A company's own skill, but not the way the company published it. */
export const editedOriginal: Check = ({ subject, provenance: { source } }) => {
  if (source === null || source.company === null) return null;
  const { repo, comparison, company } = source;
  if (comparison.state !== "different") return null;
  return blocked(
    `${subject.name} is recorded as coming from ${company.name}, but the files are different.`,
    [
      `Not in any version at github.com/${repo}: ${listSome(comparison.different)}.`,
      "Either it was edited afterwards, or it is not the original.",
    ]
  );
};

export const changedCopy: Check = (evidence) => {
  const { original } = evidence.provenance;
  if (original === null || original.company === null || publisherOf(evidence) !== null) return null;
  const { repo, comparison, company } = original;
  if (comparison.state !== "different") return null;
  return blocked(`${evidence.subject.name} is a changed copy of ${company.name}'s skill.`, [
    `${comparison.identical} of its files are identical to github.com/${repo}.`,
    `Changed or added: ${listSome(comparison.different)}.`,
  ]);
};

export const unknownSource: Check = ({ subject, provenance: { source } }) => {
  if (source !== null) return null;
  const headline = `Nothing shows where ${subject.name} comes from.`;
  return { verdict: "unknown", headline, summary: headline, details: [] };
};

export const unconfirmedSource: Check = (evidence) => {
  const { source } = evidence.provenance;
  if (source === null || isSame(source.comparison)) return null;
  switch (source.comparison.state) {
    case "different":
      return questioned(evidence, "its files are different", [
        `These files are not in that repository: ${listSome(source.comparison.different)}.`,
      ]);
    case "not there":
      return questioned(evidence, "that repository never contained it");
    default:
      return questioned(
        evidence,
        "that repository could not be reached, so its files could not be compared"
      );
  }
};

export const downloadedPackages: Check = (evidence) => {
  const comparison = evidence.provenance.source?.comparison;
  if (comparison?.state !== "same with packages") return null;
  return questioned(evidence, "it also contains downloaded npm packages", [
    `${comparison.packageFiles} files in node_modules are not part of it and were not checked.`,
  ]);
};
