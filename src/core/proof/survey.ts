import { Effect, Option } from "effect";
import type { CompanyName } from "./company-name.ts";
import { HostNames } from "./host-names.ts";
import { bestKnown, isUnrivalled } from "./rule.ts";
import type { Competition, Question, Ranking } from "./rule.ts";
import type { Unanswered } from "./unanswered.ts";
import { WebPages } from "./web-pages.ts";
import type { Open, Page } from "./web-pages.ts";
import { frontPageOf, isNamedAfter, isShared, labelOf, plainHostOf, websiteOf } from "./website.ts";
import { WebsiteLists } from "./website-lists.ts";

type FrontPages = Readonly<{
  /** By host. One that does not exist, or did not answer, is missing. */
  frontPages: ReadonlyMap<string, Page>;
  /** False when one that matters did not answer. Then its silence proves nothing. */
  isComplete: boolean;
}>;

/** What there is to know about the websites that carry the company's name. */
export type Survey = FrontPages &
  Readonly<{
    competition: Competition;
    /** The best known first. */
    websites: readonly string[];
    /** The few of them, per list, that no better-known website competes with. */
    unrivalled: readonly string[];
  }>;

const FRONT_PAGES_PER_LIST = 3;
const UNRIVALLED_PER_LIST = 2;
const AT_ONCE = { concurrency: "unbounded" } as const;

export const unique = (values: readonly string[]): readonly string[] => [...new Set(values)];

/** A website that nobody can look up counts as real: a rival is never dropped by mistake. */
const isReal = Effect.fnUntraced(function* (
  website: string
): Effect.fn.Return<boolean, never, HostNames> {
  const { hasAddress } = yield* HostNames;
  const isThere = (host: string): Effect.Effect<boolean> =>
    hasAddress(host).pipe(Effect.orElseSucceed(() => true));
  return (yield* isThere(website)) || (yield* isThere(`www.${website}`));
});

/** Asks each list for the websites with the company's name, and for the account's own website. */
export const rank = Effect.fnUntraced(function* (
  company: CompanyName,
  homepage: string | null
): Effect.fn.Return<readonly Ranking[], Unanswered, HostNames | WebsiteLists> {
  const own = websiteOf(plainHostOf(homepage));
  const labels = new Set([...company.spellings, ...(own === null ? [] : [labelOf(own)])]);
  const lists = yield* (yield* WebsiteLists).find({ labels, whole: company.exact });
  return yield* Effect.forEach(
    lists,
    (positions) =>
      Effect.filter(bestKnown(company, positions), isReal, AT_ONCE).pipe(
        Effect.map((rivals): Ranking => ({ positions, rivals }))
      ),
    AT_ONCE
  );
});

const openAll = (
  open: Open,
  hosts: readonly string[]
): Effect.Effect<readonly (readonly [string, Option.Option<Page | null>])[]> =>
  Effect.forEach(
    hosts,
    (host) =>
      open(frontPageOf(host)).pipe(
        Effect.option,
        Effect.map((page) => [host, page] as const)
      ),
    AT_ONCE
  );

/** Waits longer for the ones that matter: without them there is no clear answer. */
const openFrontPages = Effect.fnUntraced(function* (
  thatMatter: readonly string[],
  others: readonly string[]
): Effect.fn.Return<FrontPages, never, WebPages> {
  const { open, tryOpen } = yield* WebPages;
  const [important, optional] = yield* Effect.all(
    [openAll(open, thatMatter), openAll(tryOpen, others)],
    AT_ONCE
  );
  const found = [...important, ...optional].flatMap(([host, answer]) => {
    const page = Option.getOrNull(answer);
    return page === null ? [] : [[host, page] as const];
  });
  return {
    frontPages: new Map(found),
    isComplete: important.every(([, answer]) => Option.isSome(answer)),
  };
});

/** The account's own website, if it is a whole website and carries the company's name. */
const ownWebsite = (company: CompanyName, host: string | null): readonly string[] =>
  host !== null && websiteOf(host) === host && isNamedAfter(company, host) ? [host] : [];

/** Opens the front pages that could show a connection between the account and the company. */
export const survey = Effect.fnUntraced(function* (
  { company, account }: Question,
  rankings: readonly Ranking[]
): Effect.fn.Return<Survey, never, WebPages> {
  const host = plainHostOf(account.homepage);
  const candidates = rankings.flatMap(({ rivals }) => rivals.slice(0, FRONT_PAGES_PER_LIST));
  const websites = unique([...candidates, ...ownWebsite(company, host)]).filter(
    (website) => !isShared(website)
  );
  const best = rankings.flatMap(({ rivals }) => rivals.slice(0, 1));
  const thatMatter = unique([
    ...best.filter((website) => websites.includes(website)),
    ...(host === null ? [] : [host]),
  ]);
  const others = websites.filter((website) => !thatMatter.includes(website));
  const { frontPages, isComplete } = yield* openFrontPages(thatMatter, others);
  const endsAt = new Map([...frontPages].map(([from, page]) => [from, page.endsAt] as const));
  const unrivalled = rankings.flatMap((ranking) =>
    websites
      .filter((website) => isUnrivalled(ranking, endsAt, website))
      .slice(0, UNRIVALLED_PER_LIST)
  );
  return {
    competition: { rankings, endsAt },
    websites,
    unrivalled: unique(unrivalled),
    frontPages,
    isComplete,
  };
});
