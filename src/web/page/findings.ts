/** A name, and what is known under that name. */
export type Finding = Readonly<{ name: string; facts: readonly string[] }>;

/** What an assessment says, in the parts in which a report shows it. */
export type Findings = Readonly<{
  /** Why the verdict is what it is. */
  reasons: readonly string[];
  /** What the skill does, according to the review. Empty when it was not reviewed. */
  summary: readonly string[];
  notes: readonly string[];
  others: readonly Finding[];
}>;

const REASONS = "Why";
const SUMMARY = "What it does";
const NOTES = "Worth knowing";
const SOURCE = "Source";
const OTHER = "Also";

/**
 * Details such as "Contains scripts: a.sh." start with one of these names. Any other text before
 * a colon belongs to a sentence, and that sentence has to stay among the reasons.
 */
const NAMED =
  /^(Source|What it does|Worth knowing|Changed or added|Runs by itself when the skill loads|Contains scripts|Contains compiled programs|Internet addresses in its (?:code|text)|Refers to|Has encoded or invisible text|Can do harm|Only talks about|Not reviewed \([^)]*\)): (.+)$/s;

/** After these, a detail without a name says more about the same thing. */
const CONTINUED = new Set([REASONS, NOTES, SOURCE, OTHER]);
const SHOWN_APART = new Set([REASONS, SUMMARY, NOTES]);

const nameFor = (previous: Finding | undefined): string => {
  if (!previous) return REASONS;
  return CONTINUED.has(previous.name) ? previous.name : OTHER;
};

const readDetail = (detail: string, previous: Finding | undefined): Finding => {
  const [, name, fact] = NAMED.exec(detail) ?? [];
  return name && fact ? { name, facts: [fact] } : { name: nameFor(previous), facts: [detail] };
};

const nameDetails = (details: readonly string[]): readonly Finding[] =>
  details.reduce<readonly Finding[]>((findings, detail) => {
    const previous = findings.at(-1);
    const next = readDetail(detail, previous);
    if (previous?.name !== next.name) return [...findings, next];
    return [...findings.slice(0, -1), { ...next, facts: [...previous.facts, ...next.facts] }];
  }, []);

export const sortDetails = (details: readonly string[]): Findings => {
  const findings = nameDetails(details);
  const factsUnder = (wanted: string): readonly string[] =>
    findings.filter(({ name }) => name === wanted).flatMap(({ facts }) => facts);
  return {
    reasons: factsUnder(REASONS),
    summary: factsUnder(SUMMARY),
    notes: factsUnder(NOTES),
    others: findings.filter(({ name }) => !SHOWN_APART.has(name)),
  };
};
