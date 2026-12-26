import type { Assessment, Subject } from "./assessment.ts";
import { findMentions, imitatedAccount } from "./claims.ts";
import type { Claim } from "./claims.ts";
import { isOfficial } from "./comparison.ts";
import type { Comparison, Comparisons, OfficialComparison } from "./comparison.ts";
import { publisherOfRepo } from "./registry.ts";
import type { Publisher, RegistryData } from "./registry.ts";
import type { Match } from "./repository.ts";
import { listSome } from "./wording.ts";

/** Everything known about a skill that matches no company's published files. */
type Evidence = Readonly<{
  subject: Subject;
  /** The source as shown to the user. */
  source: string;
  sourcePublisher: Publisher | null;
  /** The comparison with the recorded source, if that could be made. */
  atSource: Comparison | undefined;
  /** The company-published skill that has most in common with this one. */
  official: OfficialComparison | undefined;
  /** A company this skill says it is from, although its source is not that company's. */
  falseClaim: Claim | undefined;
  /** False when that company's repositories could not be read. */
  isClaimChecked: boolean;
  mentions: readonly Publisher[];
  /** The official account that the source's account name imitates. */
  imitated: string | null;
  incomplete: readonly string[];
}>;

/** One way to explain a mismatch. Null when it does not apply. */
type Explanation = (evidence: Evidence) => Assessment | null;

/** npm packages that were downloaded after the plugin, because its package.json asks for them. */
const differsOnlyInPackages = ({ files }: Subject, { different }: Match): boolean =>
  different.length > 0 &&
  files.has("package.json") &&
  different.every((path) => path.startsWith("node_modules/"));

const gatherEvidence = (
  subject: Subject,
  registry: RegistryData,
  claims: readonly Claim[],
  { found, unreachable }: Comparisons
): Evidence => {
  const { name, aliases, origin } = subject;
  const sourcePublisher = publisherOfRepo(registry, origin.repo);
  const falseClaim = claims.find((claim) => claim.publisher !== sourcePublisher);
  const unreadPublishers = unreachable.map((slug) => publisherOfRepo(registry, slug));
  const names = [...new Set([name, ...aliases])];
  return {
    subject,
    source: origin.repo ? `github.com/${origin.repo}` : origin.label,
    sourcePublisher,
    atSource: found.find((comparison) => comparison.slug === origin.repo),
    official: found.filter(isOfficial).toSorted((a, b) => b.match.identical - a.match.identical)[0],
    falseClaim,
    isClaimChecked: !unreadPublishers.some((publisher) => publisher === falseClaim?.publisher),
    mentions: [...new Set(names.flatMap((text) => findMentions(registry, text)))],
    imitated: origin.repo ? imitatedAccount(registry, origin.repo) : null,
    incomplete:
      unreachable.length > 0
        ? [`Could not reach ${listSome(unreachable)}, so this check is incomplete.`]
        : [],
  };
};

const downloadedPackages: Explanation = ({ subject, official, incomplete }) => {
  if (!official || !differsOnlyInPackages(subject, official.match)) return null;
  const { slug, publisher, match } = official;
  return {
    verdict: "unknown",
    headline: `${subject.name} is published by ${publisher.name}, but it also contains downloaded npm packages.`,
    details: [
      `Everything else matches github.com/${slug} at ${match.commit.slice(0, 8)}.`,
      `${match.different.length} files in node_modules are not part of it and were not checked.`,
      ...incomplete,
    ],
    publisher: publisher.name,
  };
};

const editedOriginal: Explanation = ({ subject, official, sourcePublisher, incomplete }) => {
  if (!sourcePublisher || !official || official.slug !== subject.origin.repo) return null;
  return {
    verdict: "blocked",
    headline: `${subject.name} is recorded as coming from ${sourcePublisher.name}, but the files are different.`,
    details: [
      `Not in any version at github.com/${official.slug}: ${listSome(official.match.different)}.`,
      "Either it was edited on this computer, or it is not the original.",
      ...incomplete,
    ],
  };
};

const changedCopy: Explanation = ({ subject, official, source, incomplete }) => {
  if (!official || official.match.identical === 0) return null;
  const { slug, publisher, match } = official;
  return {
    verdict: "blocked",
    headline: `${subject.name} is a changed copy of ${publisher.name}'s skill.`,
    details: [
      `${match.identical} of its files are identical to github.com/${slug}.`,
      `Changed or added: ${listSome(match.different)}.`,
      `Source: ${source}.`,
      ...incomplete,
    ],
  };
};

const falselyClaimed: Explanation = ({ subject, falseClaim, isClaimChecked, source }) => {
  if (!falseClaim || !isClaimChecked) return null;
  const company = falseClaim.publisher.name;
  return {
    verdict: "blocked",
    headline: `${subject.name} says it is from ${company}, but that could not be confirmed.`,
    details: [
      `It says "${falseClaim.quote}".`,
      subject.origin.repo
        ? `It was installed from ${source}, which is not a known ${company} account.`
        : `Source: ${source}. It matches no known ${company} skill.`,
    ],
  };
};

const imitatedSource: Explanation = ({ subject, imitated, mentions, falseClaim, source }) => {
  const namesCompany = mentions.length > 0 || falseClaim !== undefined;
  if (imitated === null || !namesCompany) return null;
  return {
    verdict: "blocked",
    headline: `${subject.name} comes from an account that imitates a real one.`,
    details: [`The source is ${source}. The official account is github.com/${imitated}.`],
  };
};

const describeSource = ({ subject, atSource }: Evidence): readonly string[] => {
  if (!atSource) return [];
  const { different } = atSource.match;
  if (different.length === 0) return ["Its files match that repository."];
  return differsOnlyInPackages(subject, atSource.match)
    ? [
        `Its files match that repository, except for ${different.length} downloaded npm files, which were not checked.`,
      ]
    : [`These files are not in that repository: ${listSome(different)}.`];
};

const unconfirmed = (evidence: Evidence): Assessment => {
  const { subject, source, sourcePublisher, mentions, falseClaim, official, imitated } = evidence;
  const others = mentions.filter((publisher) => publisher !== sourcePublisher);
  return {
    verdict: "unknown",
    headline: `${subject.name} has no confirmed publisher.`,
    details: [
      `Source: ${source}.`,
      ...describeSource(evidence),
      ...others.map(
        ({ name }) => `${name} is in its name, but nothing shows that it comes from ${name}.`
      ),
      ...(falseClaim ? [`It says "${falseClaim.quote}", which could not be checked.`] : []),
      ...(official ? [`${official.publisher.name} has a different skill with the same name.`] : []),
      ...(imitated ? [`The account name is very close to the official "${imitated}".`] : []),
      ...evidence.incomplete,
    ],
  };
};

/** In order of importance: the first one that applies is shown. */
const EXPLANATIONS: readonly Explanation[] = [
  downloadedPackages,
  editedOriginal,
  changedCopy,
  falselyClaimed,
  imitatedSource,
];

/** Explains a skill that matches no company's published files. */
export const explainMismatch = (
  subject: Subject,
  registry: RegistryData,
  claims: readonly Claim[],
  comparisons: Comparisons
): Assessment => {
  const evidence = gatherEvidence(subject, registry, claims, comparisons);
  const explained = EXPLANATIONS.map((explain) => explain(evidence)).find((one) => one !== null);
  return explained ?? unconfirmed(evidence);
};
