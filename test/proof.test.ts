import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { Effect, Layer } from "effect";
import type { Account } from "../src/core/accounts.ts";
import { AccountProof } from "../src/core/proof/account-proof.ts";
import type { Finding } from "../src/core/proof/account-proof.ts";
import { readCompanyName } from "../src/core/proof/company-name.ts";
import { HostNames } from "../src/core/proof/host-names.ts";
import { McpRegistry } from "../src/core/proof/mcp-registry.ts";
import { findProof, mayBelong, vouchesFor } from "../src/core/proof/rule.ts";
import type { Positions } from "../src/core/proof/rule.ts";
import { Unanswered } from "../src/core/proof/unanswered.ts";
import { WebPages } from "../src/core/proof/web-pages.ts";
import type { Page } from "../src/core/proof/web-pages.ts";
import { isNamedAfter } from "../src/core/proof/website.ts";
import { WebsiteLists } from "../src/core/proof/website-lists.ts";
import { answersDuring, attacks, cases, recordedAnswers } from "./test-data.ts";
import type { Answers } from "./test-data.ts";

/** How much of the Majestic list comes with the tool. */
const MAJESTIC_LENGTH = 200_000;

const inList = (standing: Answers["standing"], list: "majestic" | "tranco"): Positions =>
  new Map(
    Object.entries(standing).flatMap(([website, positions]) => {
      const position = positions[list];
      const isIncluded = list === "tranco" || (position ?? Infinity) <= MAJESTIC_LENGTH;
      return position !== undefined && isIncluded ? [[website, position] as const] : [];
    })
  );

/** An outside world that gives the recorded answers. Whatever is not recorded does not exist. */
const worldOf = (
  { registry, pages, withoutAddress, givesAwaySubdomains, standing }: Answers,
  isDown: (what: string) => boolean = () => false
): Layer.Layer<AccountProof> => {
  const lists = [inList(standing, "majestic"), inList(standing, "tranco")];
  const answer = <A>(what: string, value: A): Effect.Effect<A, Unanswered> =>
    isDown(what)
      ? Effect.fail(new Unanswered({ source: what, reason: "down" }))
      : Effect.succeed(value);
  const openPage = (url: string): Effect.Effect<Page | null, Unanswered> =>
    answer(url, pages[url] ?? null);
  const isCustomerName = (host: string): boolean =>
    givesAwaySubdomains.some((website) => host.endsWith(`.${website}`));
  const sources = Layer.mergeAll(
    Layer.succeed(WebPages, { open: openPage, tryOpen: openPage }),
    Layer.succeed(McpRegistry, { find: () => answer("registry", registry) }),
    Layer.succeed(WebsiteLists, { find: () => answer("lists", lists) }),
    Layer.succeed(HostNames, {
      hasAddress: (host) => {
        const isKnown = standing[host] !== undefined && !withoutAddress.includes(host);
        return answer(host, isKnown || isCustomerName(host));
      },
    })
  );
  return AccountProof.layer.pipe(Layer.provide(sources));
};

const accountIn = ({ accounts }: Answers, login: string): Account => {
  const recorded = accounts[login] ?? assert.fail(`no answer for ${login}`);
  const unknown = { login, name: null, homepage: null, isWebsiteProven: false };
  if (recorded.kind === "person") return { ...unknown, isPersonal: true };
  const { name, website, isWebsiteProven } = recorded;
  return { ...unknown, isPersonal: false, name, homepage: website, isWebsiteProven };
};

const relate = (
  company: string,
  login: string,
  answers: Answers = recordedAnswers,
  isDown?: (what: string) => boolean
): Effect.Effect<Finding> =>
  AccountProof.pipe(
    Effect.flatMap((proof) => proof.relate(company, accountIn(answers, login))),
    Effect.provide(worldOf(answers, isDown))
  );

it.effect("proof: every case ends as expected with the recorded answers", () =>
  Effect.gen(function* () {
    const results = yield* Effect.forEach(cases, ({ company, account, expected }) =>
      relate(company, account).pipe(
        Effect.map(({ relation }) => ({ company, account, relation, expected }))
      )
    );
    assert.deepEqual(
      results.filter((one) => one.relation !== one.expected),
      []
    );
  })
);

it.effect("proof: every attack ends as expected", () =>
  Effect.gen(function* () {
    const results = yield* Effect.forEach(attacks, (one) =>
      relate(one.company, one.account, answersDuring(one)).pipe(
        Effect.map(({ relation }) => ({ attack: one.attack, relation, expected: one.expected }))
      )
    );
    assert.deepEqual(
      results.filter((one) => one.relation !== one.expected),
      []
    );
  })
);

it.effect("proof: a source that is down never proves anything, and never rules anything out", () =>
  Effect.gen(function* () {
    const sources: Readonly<Record<string, (what: string) => boolean>> = {
      pages: (what) => what.startsWith("https://"),
      "the MCP Registry": (what) => what === "registry",
      "the lists": (what) => what === "lists",
      "host names": (what) => !what.startsWith("https://") && what.includes("."),
    };
    const fakes = [
      ...attacks.map((one) => ({ ...one, answers: answersDuring(one) })),
      ...cases.filter((one) => !one.belongs).map((one) => ({ ...one, answers: recordedAnswers })),
    ];
    const results = yield* Effect.forEach(Object.entries(sources), ([source, isDown]) =>
      Effect.forEach(fakes, ({ company, account, answers }) =>
        relate(company, account, answers, isDown).pipe(
          Effect.map(({ relation }) => {
            const isPersonal = answers.accounts[account]?.kind === "person";
            return { source, company, account, relation, isPersonal };
          })
        )
      )
    ).pipe(Effect.map((all) => all.flat()));
    assert.deepEqual(
      results.filter((one) => one.relation === "proven"),
      []
    );
    const isNeeded = (source: string): boolean => source === "pages" || source === "the lists";
    assert.deepEqual(
      results.filter(
        (one) => isNeeded(one.source) && !one.isPersonal && one.relation === "unrelated"
      ),
      []
    );
  })
);

it.effect("proof: only a silent page that matters keeps the answer open", () =>
  Effect.gen(function* () {
    const ask = (silent: string): Effect.Effect<string> =>
      relate("Okta", "keycloak", recordedAnswers, (what) => what === silent).pipe(
        Effect.map(({ relation, isComplete }) => (isComplete ? relation : `perhaps ${relation}`))
      );
    assert.equal(yield* ask("nothing"), "unrelated");
    assert.equal(yield* ask("https://okta.ninja/"), "unrelated");
    assert.equal(yield* ask("https://dev.okta.com/"), "unrelated");
    assert.equal(yield* ask("https://okta.com/"), "perhaps unconfirmed");
  })
);

it.effect("proof: says what proves it, and which website is the company's", () =>
  Effect.gen(function* () {
    const stripe = yield* relate("Stripe", "stripe");
    assert.deepEqual(stripe.wellKnown, ["stripe.com"]);
    assert.equal(stripe.proof?.isProof, true);
    const person = yield* relate("Vercel", "leerob");
    assert.deepEqual(person, {
      relation: "unrelated",
      proof: null,
      wellKnown: ["vercel.com"],
      isComplete: true,
    });
  })
);

it.effect("proof: a person's account is never the company's, even with the company's name", () =>
  Effect.gen(function* () {
    const accounts = { ...recordedAnswers.accounts, stripe: { kind: "person" } as const };
    const { relation } = yield* relate("Stripe", "stripe", { ...recordedAnswers, accounts });
    assert.equal(relation, "unrelated");
  })
);

it("rule: a better-known website that sends its visitors here is no rival", () => {
  const profile = { login: "acme", name: null, homepage: "acme.dev", website: null };
  const account = { ...profile, isPersonal: false, isWebsiteProven: true };
  const question = { company: readCompanyName("Acme"), account };
  const positions = new Map([
    ["acme.com", 100],
    ["acme.dev", 5_000],
  ]);
  const rankings = [{ positions, rivals: ["acme.com", "acme.dev"] }];
  const tie = { website: "acme.dev", foundOn: "GitHub", isProof: true } as const;
  const proofWhenItEndsAt = (end: string): typeof tie | null =>
    findProof(question, { rankings, endsAt: new Map([["acme.com", end]]) }, [tie]) && tie;
  assert.equal(proofWhenItEndsAt("www.acme.dev"), tie);
  assert.equal(proofWhenItEndsAt("acme.com"), null);
});

it("names: are read the way a person sees them", () => {
  const short = (name: string): string => readCompanyName(name).short;
  assert.equal(short("Strіpe"), "stripe");
  assert.equal(short("The Official Stripe Team, Inc."), "stripe");
  assert.equal(short("Hugging Face"), "hugging face");
  assert.equal(short("Scale AI"), "scale");
  assert.equal(short("The Company"), "the company");
  assert.ok(readCompanyName("Fly.io").exact.has("flyio"));
  assert.ok(readCompanyName("Stripe").spellings.has("getstripe"));
});

it("names: one without a Latin letter matches nothing", () => {
  const company = readCompanyName("株式会社");
  assert.equal(company.exact.size, 0);
  assert.equal(isNamedAfter(company, "get.com"), false);
  const account = { login: "anyone", name: null, homepage: null, website: null };
  const links = { anyone: 5 };
  const somebody = { ...account, isPersonal: false, isWebsiteProven: false };
  const question = { company, account: somebody };
  assert.equal(vouchesFor(question, links), false);
  assert.equal(mayBelong(question, { rankings: [], endsAt: new Map() }, []), true);
});
