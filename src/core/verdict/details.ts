import type { Owner } from "../accounts.ts";
import type { Behaviour } from "../behaviour.ts";
import { isSame } from "../comparison.ts";
import type { UnreadFile } from "../contents.ts";
import type { Danger } from "../dangers.ts";
import type { Facts } from "../facts.ts";
import type { Tie } from "../proof/rule.ts";
import type { Source } from "../provenance.ts";
import type { Review } from "../reviewer.ts";
import { count, listSome } from "../wording.ts";
import { describeConcern } from "./content-problems.ts";
import { publisherOf } from "./evidence.ts";
import type { Evidence } from "./evidence.ts";

const MAX_NOTES = 4;

const line = (label: string, values: readonly string[]): readonly string[] =>
  values.length > 0 ? [`${label}: ${listSome(values)}.`] : [];

const describeProof = ({ website, foundOn, url }: Tie): string => {
  if (foundOn === "GitHub") return `GitHub verified that this account owns ${website}.`;
  return url === undefined
    ? `The ${foundOn} verified that this account belongs to the owner of ${website}.`
    : `${url} links to this account as its own.`;
};

const describeOwner = ({ account, standing }: Owner): string => {
  const kind = account.isPersonal ? "a personal account" : "an organisation";
  const year = standing.since.slice(0, 4);
  const followers = count(standing.followers, "follower");
  const stars = count(standing.stars, "star");
  return `${account.login} is ${kind} on GitHub since ${year}, with ${followers}. This repository has ${stars}.`;
};

const describePlace = ({ repo, comparison }: Source): string => {
  const isKnownVersion = isSame(comparison) && "commit" in comparison;
  return isKnownVersion
    ? `Source: github.com/${repo}, version ${comparison.commit.slice(0, 8)}.`
    : `Source: github.com/${repo}.`;
};

/** For a skill that was found in another repository than the one it was taken from. */
const describeCopy = (taken: string | null, original: string): readonly string[] =>
  taken === null || taken === original ? [] : [`github.com/${taken} has an exact copy of it.`];

const describeSource = (evidence: Evidence): readonly string[] => {
  const { source } = evidence.provenance;
  const { origin } = evidence.subject;
  if (source === null) return [`Source: ${origin.label}.`];
  const proof = publisherOf(evidence)?.proof ?? null;
  return [
    describePlace(source),
    ...describeCopy(origin.repo, source.repo),
    ...(proof === null ? [] : [describeProof(proof)]),
    ...(source.owner === null ? [] : [describeOwner(source.owner)]),
  ];
};

/** A part of a large skill can be without one, when it only holds libraries. */
const describeSummaries = (reviews: readonly Review[]): readonly string[] => {
  const summaries = reviews.map(({ summary }) => summary).filter(Boolean);
  return summaries.length > 0 ? [`What it does: ${summaries.join(" ")}`] : [];
};

/** Well-known addresses come last, so they cannot push a strange one out of view. */
const strangeFirst = (
  hosts: readonly string[],
  wellKnown: ReadonlySet<string>
): readonly string[] => [
  ...hosts.filter((host) => !wellKnown.has(host)),
  ...hosts.filter((host) => wellKnown.has(host)),
];

/** Shown whatever the reviewer says, so a fooled reviewer cannot hide them. */
const describeFacts = (facts: Facts, wellKnownHosts: ReadonlySet<string>): readonly string[] => [
  ...line("Runs by itself when the skill loads", facts.runsOnLoad),
  ...line("Contains scripts", facts.scripts),
  ...line("Contains compiled programs", facts.programs),
  ...line("Internet addresses in its code", strangeFirst(facts.hosts, wellKnownHosts)),
  ...line("Internet addresses in its text", strangeFirst(facts.links, wellKnownHosts)),
  ...line("Refers to", facts.secrets),
  ...line("Has encoded or invisible text", facts.hidden),
];

const listDangers = (dangers: readonly Danger[]): readonly string[] =>
  [...Map.groupBy(dangers, ({ kind }) => kind)].map(([kind, found]) => {
    const files = new Set(found.map(({ file }) => file));
    return `it ${kind} (${listSome([...files])})`;
  });

const describeDangers = ({ excused, unexcused }: Behaviour): readonly string[] => [
  ...line("Can do harm", listDangers([...unexcused, ...excused.stated])),
  ...line("Only talks about", listDangers(excused.mentioned)),
];

const describeUnread = (unread: readonly UnreadFile[]): readonly string[] =>
  [...Map.groupBy(unread, (file) => file.reason)].flatMap(([reason, files]) =>
    line(
      `Not reviewed (${reason})`,
      files.map((file) => file.path)
    )
  );

const describeNotes = (reviews: readonly Review[]): readonly string[] => {
  const notes = reviews.flatMap(({ concerns }) => concerns).filter(({ serious }) => !serious);
  const hidden = notes.length - MAX_NOTES;
  return [
    ...notes.slice(0, MAX_NOTES).map((note) => `Worth knowing: ${describeConcern(note)}`),
    ...(hidden > 0 ? [`${hidden} smaller remarks were left out.`] : []),
  ];
};

const describeUnreviewed = (files: number): readonly string[] => {
  if (files === 0) return [];
  const them = files === 1 ? "it" : "them";
  return [
    `The AI model could not be reached to review ${count(files, "file")}, so only the facts above are known about ${them}.`,
  ];
};

/** What there is to know about a skill, whatever the verdict is. */
export const describeEvidence = (
  evidence: Evidence,
  wellKnownHosts: ReadonlySet<string>
): readonly string[] => {
  const { behaviour } = evidence;
  return [
    ...describeSource(evidence),
    ...describeSummaries(behaviour.reviews),
    ...describeFacts(behaviour.facts, wellKnownHosts),
    ...describeDangers(behaviour),
    ...describeUnread(behaviour.unread),
    ...describeNotes(behaviour.reviews),
    ...describeUnreviewed(behaviour.unreviewedFiles),
  ];
};
