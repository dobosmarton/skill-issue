import { Schema } from "effect";
import { DangerKind } from "../../core/danger-kind.ts";
import type { Assessment, ProblemKind, Verdict } from "../../core/assessment.ts";
import { Target } from "../api.ts";
import type { Choice, FoundRepository, Report } from "../api.ts";
import { linkToSource, targetOf, toQuery } from "../page/place.ts";

/** An agent reads everything in an answer, so a longer list would only cost it attention. */
const MOST_LISTED = 100;
const MAX_NAME = 64;
const MAX_FOLDER = 200;
/** What people call folders. Anything else could be a message to the agent. */
const PLAIN_FOLDER = /^[\w@.+/-]*$/;

const { repo, commit, folder, kind } = Target.fields;

export const SkillList = Schema.Struct({
  repo,
  commit,
  skills: Schema.Array(Schema.Struct({ name: Schema.String, folder, kind })),
  note: Schema.optionalKey(Schema.String),
});
export type SkillList = typeof SkillList.Type;

export const CheckResult = Schema.Struct({
  colour: Schema.Literals(["green", "yellow", "red"]),
  advice: Schema.String,
  reasons: Schema.Array(Schema.String),
  /** Everything dangerous that it can do, also when its description says so. */
  can_do: Schema.Array(DangerKind),
  /** The company that published it, if that is proven. */
  published_by: Schema.NullOr(Schema.String),
  checked: Target,
  /** Leads to exactly the version that was checked. */
  install_from: Schema.String,
  /** The whole report, for a person. */
  report: Schema.String,
});
export type CheckResult = typeof CheckResult.Type;

type Meaning = Readonly<{ colour: CheckResult["colour"]; advice: string }>;

const MEANINGS: Readonly<Record<Verdict, Meaning>> = {
  verified: {
    colour: "green",
    advice:
      "Nothing was found that speaks against it. Install exactly this version, from the address in install_from. For a skill, `npx skills add` takes that address as it is. A newer version has not been checked.",
  },
  unknown: {
    colour: "yellow",
    advice:
      "Do not install it on your own. Tell your user the reasons, give them the link to the report, and let them decide.",
  },
  blocked: {
    colour: "red",
    advice: "Do not install it. Tell your user the reasons.",
  },
};

/**
 * The reasons in our own words. What a skill says about itself could be written to talk an agent
 * into something, so none of it is repeated here.
 */
const REASONS: Readonly<Record<ProblemKind, string>> = {
  "edited original":
    "It is recorded as coming from a company, but its files are not the ones that the company published.",
  "changed copy": "It is a changed copy of a company's skill, and somebody else offers it.",
  "false claim": "It says that it is from a company, but it is not.",
  imitation: "It comes from an account that imitates a company.",
  "serious concern": "The review found something serious that its description does not mention.",
  "unconfirmed concern":
    "The review objects to something serious, but it could not be found in its files.",
  "unread files": "Not all of it could be read, so nobody knows all that it does.",
  "too large": "It is too large to be reviewed completely.",
  "unknown source": "Nothing shows where it comes from.",
  "unconfirmed source": "Its files could not be confirmed to come from this repository.",
  "downloaded packages": "It contains downloaded npm packages that were not checked.",
  "unconfirmed company":
    "It names a company, and nobody could find out whether that company is behind it.",
  "name of a company": "Its account has the name of a company, but belongs to a person.",
  "unreadable code": "It hides what some of its code does, so nobody can say what that is.",
  "missing programs": "It runs programs that it does not contain, so nobody can say what they do.",
  "undescribed danger": "It can do something dangerous that its description does not mention.",
  "no description": "It has no description, so nothing says what it promises.",
  "other author": "It names somebody else as its author.",
  "no review": "The AI model that reviews skills could not be reached.",
  "version from a fork":
    "This version was not published by the repository in its address. It comes from somebody else's copy.",
};

/** An answer cannot do without names. Short and without punctuation, they hold little of a message. */
const toPlainName = (name: string): string =>
  name
    .replace(/[^\p{L}\p{N}.&'_-]+/gu, " ")
    .trim()
    .slice(0, MAX_NAME);

const isPlain = ({ folder }: Choice): boolean =>
  folder.length <= MAX_FOLDER && PLAIN_FOLDER.test(folder);

/** Lists skills without their descriptions, which nobody has checked at this point. */
export const listSkills = ({ repo, commit, choices }: FoundRepository): SkillList => {
  const listed = choices.filter(isPlain).slice(0, MOST_LISTED);
  const leftOut = choices.length - listed.length;
  return {
    repo,
    commit,
    skills: listed.map(({ name, folder, kind }) => ({ name: toPlainName(name), folder, kind })),
    ...(leftOut > 0 && {
      note: `${leftOut} more were left out. To see one of them, use a link to its folder or an install command that names it.`,
    }),
  };
};

const describeMark = ({ mark }: Assessment): readonly string[] => {
  if (mark === undefined) return [];
  const company = toPlainName(mark.company);
  return [
    mark.says === "not published by"
      ? `It is about ${company}, but was not published by ${company}.`
      : `Nobody could confirm that it comes from ${company}.`,
  ];
};

/** A company's own skill can be green without a review, and then the agent has to know. */
const describeGap = ({ verdict, isReviewed }: Assessment): readonly string[] =>
  verdict === "verified" && isReviewed !== true
    ? ["What it does could not be reviewed just now. Only its publisher is confirmed."]
    : [];

export const describeReport = (report: Report, origin: string): CheckResult => {
  const { assessment } = report;
  const { verdict, problems, dangers, publisher } = assessment;
  const target = targetOf(report);
  return {
    ...MEANINGS[verdict],
    reasons: [
      ...problems.map((problem) => REASONS[problem]),
      ...describeMark(assessment),
      ...describeGap(assessment),
    ],
    can_do: dangers,
    published_by: publisher === undefined ? null : toPlainName(publisher),
    checked: target,
    install_from: linkToSource(target),
    report: `${origin}/${toQuery(target)}`,
  };
};
