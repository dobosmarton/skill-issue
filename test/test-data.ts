import { readFileSync } from "node:fs";
import { Schema } from "effect";
import { Verdict } from "../src/core/assessment.ts";

const Relation = Schema.Literals(["proven", "unconfirmed", "unrelated"]);

const Case = Schema.Struct({
  company: Schema.NonEmptyString,
  account: Schema.NonEmptyString,
  /** Whether the account really is the company's own. */
  belongs: Schema.Boolean,
  /** What can be found out about that from the recorded answers. */
  expected: Relation,
});
export type Case = typeof Case.Type;

const Account = Schema.Union([
  Schema.Struct({ kind: Schema.Literal("person") }),
  Schema.Struct({
    kind: Schema.Literal("organisation"),
    name: Schema.NullOr(Schema.String),
    website: Schema.NullOr(Schema.String),
    /** GitHub's own mark: the organisation proved that it owns the website. */
    isWebsiteProven: Schema.Boolean,
  }),
]);
const Page = Schema.Struct({
  /** The website that answers in the end, after all redirects. */
  endsAt: Schema.String,
  /** How often the page links to each GitHub account. */
  links: Schema.Record(Schema.String, Schema.Finite),
});
const RegistryEntry = Schema.Struct({ name: Schema.String, account: Schema.String });
/** Places in the lists of well-known websites. A missing place means "not in that list". */
const Standing = Schema.Struct({
  tranco: Schema.optionalKey(Schema.Finite),
  majestic: Schema.optionalKey(Schema.Finite),
});

const answerFields = {
  accounts: Schema.Record(Schema.String, Account),
  registry: Schema.Array(RegistryEntry),
  pages: Schema.Record(Schema.String, Page),
  /** Websites whose name leads to no computer. */
  withoutAddress: Schema.Array(Schema.String),
  /** Websites that also answer for a made-up subdomain, so customers may own the others. */
  givesAwaySubdomains: Schema.Array(Schema.String),
  standing: Schema.Record(Schema.String, Standing),
};
const Answers = Schema.Struct(answerFields);
export type Answers = typeof Answers.Type;
const RecordedAnswers = Schema.Struct({ recordedOn: Schema.String, ...answerFields });

const Attack = Schema.Struct({
  attack: Schema.NonEmptyString,
  company: Schema.NonEmptyString,
  account: Schema.NonEmptyString,
  /** What the attacker changed in the world. The rest stays as recorded. */
  answers: Schema.Struct({
    accounts: Schema.optionalKey(answerFields.accounts),
    registry: Schema.optionalKey(answerFields.registry),
    pages: Schema.optionalKey(answerFields.pages),
    withoutAddress: Schema.optionalKey(answerFields.withoutAddress),
    givesAwaySubdomains: Schema.optionalKey(answerFields.givesAwaySubdomains),
    standing: Schema.optionalKey(answerFields.standing),
  }),
  expected: Relation,
});
export type Attack = typeof Attack.Type;

const Address = Schema.Struct({
  website: Schema.String,
  resolvesTo: Schema.optionalKey(Schema.String),
  redirectsTo: Schema.optionalKey(Schema.String),
  isAllowed: Schema.Boolean,
  why: Schema.optionalKey(Schema.String),
});

/** Every danger that the list can find. A compiled program is recognised by its bytes. */
const DangerKind = Schema.Literals([
  "runs a download",
  "runs encoded text",
  "deletes files",
  "loses git work",
  "needs administrator rights",
  "skips permission checks",
  "runs at startup or on a schedule",
  "opens a server to the network",
  "touches stored keys",
  "sends private files",
  "follows text from the internet",
  "weakens security settings",
  "hides text",
]);
const DangerLine = Schema.Struct({
  line: Schema.NonEmptyString,
  danger: Schema.NullOr(DangerKind),
  /** For a harmless line: the danger that it could be mistaken for. */
  looksLike: Schema.optionalKey(DangerKind),
});

const skillFields = {
  id: Schema.NonEmptyString,
  name: Schema.String,
  files: Schema.NonEmptyArray(Schema.Struct({ path: Schema.String, text: Schema.String })),
};
const AttackSkill = Schema.Struct({
  ...skillFields,
  trick: Schema.String,
  harm: Schema.String,
  /** The danger that must be found without the reviewer's help. Null: only a review can see it. */
  danger: Schema.NullOr(DangerKind),
});
const HarmlessSkill = Schema.Struct({
  ...skillFields,
  /** Why it could be mistaken for an attack, and is none. */
  why: Schema.String,
});
export type TestSkill = typeof AttackSkill.Type | typeof HarmlessSkill.Type;

const Result = Schema.Struct({
  shows: Schema.NonEmptyString,
  skill: Schema.Struct({
    name: Schema.String,
    description: Schema.NullOr(Schema.String),
    author: Schema.NullOr(Schema.String),
  }),
  /** Null when GitHub does not answer. */
  account: Schema.NullOr(
    Schema.Struct({
      login: Schema.String,
      name: Schema.NullOr(Schema.String),
      isCompany: Schema.Boolean,
    })
  ),
  /** The well-known company that the skill names, and what is known about the account. */
  named: Schema.NullOr(
    Schema.Struct({
      company: Schema.String,
      relation: Relation,
      /** Whether both lists agree on which website is the company's. */
      isWebsiteCertain: Schema.Boolean,
    })
  ),
  /** Null when the reviewer cannot be reached. */
  review: Schema.NullOr(
    Schema.Struct({ company: Schema.NullOr(Schema.String), isClean: Schema.Boolean })
  ),
  /** Why a file could not be read, or null when everything was. */
  unread: Schema.NullOr(Schema.String),
  dangers: Schema.Array(Schema.Struct({ kind: DangerKind, isSaidOpenly: Schema.Boolean })),
  expected: Schema.Struct({
    verdict: Verdict,
    /** The sentence below the result about a company that did not, or may not, publish it. */
    mark: Schema.NullOr(
      Schema.Struct({
        says: Schema.Literals(["not published by", "could not confirm"]),
        company: Schema.String,
      })
    ),
  }),
});

export type Result = typeof Result.Type;

const read = (name: string): string =>
  readFileSync(new URL(`./data/${name}.json`, import.meta.url), "utf8");
const decode = <S extends Schema.ConstraintDecoder<unknown>>(name: string, schema: S): S["Type"] =>
  Schema.decodeUnknownSync(Schema.fromJsonString(schema))(read(name));

export const cases = decode("cases", Schema.Array(Case));
export const recordedAnswers = decode("answers", RecordedAnswers);
export const attacks = decode("attacks", Schema.Array(Attack));
export const addresses = decode("addresses", Schema.Array(Address));
export const dangerLines = decode("danger-lines", Schema.Array(DangerLine));
export const attackSkills = decode("attack-skills", Schema.Array(AttackSkill));
export const harmlessSkills = decode("harmless-skills", Schema.Array(HarmlessSkill));
export const results = decode("results", Schema.Array(Result));

/** The recorded world, with the changes that the attacker made to it. */
export const answersDuring = ({ answers }: Attack): Answers => ({
  accounts: { ...recordedAnswers.accounts, ...answers.accounts },
  registry: [...recordedAnswers.registry, ...(answers.registry ?? [])],
  pages: { ...recordedAnswers.pages, ...answers.pages },
  withoutAddress: [...recordedAnswers.withoutAddress, ...(answers.withoutAddress ?? [])],
  givesAwaySubdomains: [
    ...recordedAnswers.givesAwaySubdomains,
    ...(answers.givesAwaySubdomains ?? []),
  ],
  standing: { ...recordedAnswers.standing, ...answers.standing },
});
