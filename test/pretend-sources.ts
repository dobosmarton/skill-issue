import { Effect, Layer } from "effect";
import { Accounts } from "../src/core/accounts.ts";
import type { Account } from "../src/core/accounts.ts";
import type { OutsideWorld } from "../src/core/outside-world.ts";
import { AccountProof } from "../src/core/proof/account-proof.ts";
import { HostNames } from "../src/core/proof/host-names.ts";
import { KnownWebsites } from "../src/core/proof/known-websites.ts";
import { McpRegistry } from "../src/core/proof/mcp-registry.ts";
import type { Positions } from "../src/core/proof/rule.ts";
import { Unanswered } from "../src/core/proof/unanswered.ts";
import { WebPages } from "../src/core/proof/web-pages.ts";
import type { Page } from "../src/core/proof/web-pages.ts";
import { WebsiteLists } from "../src/core/proof/website-lists.ts";
import { SkillDirectory } from "../src/core/skill-directory.ts";
import type { Listing } from "../src/core/skill-directory.ts";
import { ownerOf } from "../src/core/source.ts";

/** What GitHub and the directory of skills know. A test can add to it at any time. */
export type Known = Readonly<{
  /** By repository. Null means that GitHub gives no answer. */
  accounts: Map<string, Partial<Account> | null>;
  listings: Listing[];
}>;

const SINCE = { since: "2019-05-04T00:00:00Z", followers: 12, stars: 3 };

/** The only well-known company in this world. Its website links to its GitHub account. */
const WEBSITE = "acme.com";
const ACCOUNT = "acme";
const FRONT_PAGE: Page = { endsAt: WEBSITE, links: { [ACCOUNT]: 1 } };
const POSITIONS: Positions = new Map([[WEBSITE, 100]]);

const down = new Unanswered({ source: "GitHub", reason: "down" });

/** An account is a person's, unless it is Acme's or the test says something else. */
const toAccount = (slug: string, known: Partial<Account>): Account => {
  const login = ownerOf(slug);
  const isAcme = login === ACCOUNT;
  return {
    login,
    name: isAcme ? "Acme" : null,
    isPersonal: !isAcme,
    homepage: isAcme ? `https://${WEBSITE}` : null,
    isWebsiteProven: false,
    ...known,
  };
};

const pretendAccounts = ({ accounts }: Known): Layer.Layer<Accounts> =>
  Layer.succeed(Accounts, {
    ownerOf: (slug) => {
      const known = accounts.get(slug);
      return known === null
        ? Effect.fail(down)
        : Effect.succeed({ account: toAccount(slug, known ?? {}), standing: SINCE });
    },
  });

const pretendDirectory = ({ listings }: Known): Layer.Layer<SkillDirectory> =>
  Layer.succeed(SkillDirectory, {
    find: (name) => Effect.succeed(listings.filter((listing) => listing.name === name)),
  });

const openPage = (url: string): Effect.Effect<Page | null> =>
  Effect.succeed(new URL(url).hostname === WEBSITE ? FRONT_PAGE : null);

const websites = Layer.mergeAll(
  Layer.succeed(WebsiteLists, { find: () => Effect.succeed([POSITIONS, POSITIONS]) }),
  Layer.succeed(WebPages, { open: openPage, tryOpen: openPage }),
  Layer.succeed(McpRegistry, { find: () => Effect.succeed([]) }),
  Layer.succeed(HostNames, { hasAddress: (host) => Effect.succeed(host === WEBSITE) })
);

/** Everything outside this computer. Only the answers are made up, not what follows from them. */
export const pretendSources = (known: Known): Layer.Layer<OutsideWorld> =>
  Layer.mergeAll(
    pretendAccounts(known),
    pretendDirectory(known),
    AccountProof.layer,
    KnownWebsites.layer
  ).pipe(Layer.provideMerge(websites));
