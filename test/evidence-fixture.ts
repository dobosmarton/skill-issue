import type { Behaviour } from "../src/core/behaviour.ts";
import type { Evidence, Named } from "../src/core/verdict/evidence.ts";

/** Reviewed, and nothing was found. */
export const HARMLESS_BEHAVIOUR: Behaviour = {
  facts: {
    runsOnLoad: [],
    scripts: [],
    hosts: [],
    links: [],
    secrets: [],
    hidden: [],
    programs: [],
  },
  excused: { stated: [], mentioned: [] },
  unexcused: [],
  missing: [],
  unread: [],
  tooLarge: [],
  isReadable: true,
  isFullyRead: true,
  reviews: [{ summary: "Helps.", company: "", concerns: [] }],
  unreviewedFiles: 0,
};

type Source = NonNullable<Evidence["provenance"]["source"]>;
type Account = NonNullable<Source["owner"]>["account"];

/** A repository that really has the skill. Its owner is a private person, unless told otherwise. */
export const sourceOf = (login: string, account: Partial<Account> = {}): Source => ({
  repo: `${login}/skills`,
  comparison: { state: "same", commit: "0123456789" },
  owner: {
    account: {
      login,
      name: null,
      isPersonal: true,
      homepage: null,
      isWebsiteProven: false,
      ...account,
    },
    standing: { since: "2019-05-04T00:00:00Z", followers: 12, stars: 3 },
  },
  company: null,
});

/** What there is to know about the skill "notes" when nothing is wrong with it. */
export const evidenceFrom = (
  source: Source | null,
  { named = [], ...behaviour }: Partial<Behaviour> & Readonly<{ named?: readonly Named[] }> = {}
): Evidence => {
  const self = [{ name: "notes", description: "Helps with notes.", author: null }];
  const origin = { repo: source?.repo ?? null, folder: "", commit: null, label: "nowhere" };
  return {
    subject: { name: "notes", self, origin },
    provenance: { source, original: null },
    named,
    behaviour: { ...HARMLESS_BEHAVIOUR, ...behaviour },
  };
};
