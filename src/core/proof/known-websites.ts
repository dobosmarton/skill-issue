import { Context, Effect, Layer } from "effect";
import type { Positions } from "./rule.ts";
import { labelOf, websiteOf } from "./website.ts";
import { WebsiteLists } from "./website-lists.ts";

/** Nobody has to be told to look twice at an address that is this well known. */
const WELL_KNOWN = 10_000;
/** A name this famous is meant when a website carries it. */
const FAMOUS = 5_000;
/** What is put around a company's name to offer skills under it. */
const OFFER = "(?:official|agents?|ai|claude|mcp|plugins?|skills?)";
const OFFER_AROUND = new RegExp(`^(?:${OFFER}-)+|(?:-?${OFFER})+$`, "g");

const isUpTo = (positions: Positions, website: string, limit: number): boolean =>
  (positions.get(website) ?? Infinity) <= limit;

/** "stripe" for "stripe-skills.com". Null when nothing is offered under a name. */
const nameWithOffer = (website: string): string | null => {
  const label = website.split(".")[0] ?? "";
  const name = label.replace(OFFER_AROUND, "");
  return name === label || name === "" ? null : name.replaceAll("-", "");
};

/** The best-known website called exactly like this. */
const bestCalled = (name: string, positions: Positions): string | null =>
  [...positions]
    .filter(([website, position]) => labelOf(website) === name && position <= FAMOUS)
    .toSorted(([, a], [, b]) => a - b)[0]?.[0] ?? null;

const make = Effect.gen(function* () {
  const { find } = yield* WebsiteLists;
  /** Without an answer, no website is known. That never makes a result better. */
  const findCalled = (labels: ReadonlySet<string>): Effect.Effect<readonly Positions[]> =>
    find({ labels, whole: new Set() }).pipe(Effect.orElseSucceed(() => []));

  return KnownWebsites.of({
    among: Effect.fnUntraced(function* (hosts) {
      const websites = new Map(hosts.map((host) => [host, websiteOf(host) ?? host] as const));
      const lists = yield* findCalled(new Set([...websites.values()].map(labelOf)));
      const isKnown = (website: string): boolean =>
        lists.length > 0 && lists.every((positions) => isUpTo(positions, website, WELL_KNOWN));
      return new Set(hosts.filter((host) => isKnown(websites.get(host) ?? host)));
    }),
    imitatedBy: Effect.fnUntraced(function* (host) {
      const website = websiteOf(host);
      const name = website === null ? null : nameWithOffer(website);
      if (name === null) return null;
      const found = (yield* findCalled(new Set([name]))).map((list) => bestCalled(name, list));
      const [original = null] = found;
      return found.every((one) => one === original) ? original : null;
    }),
  });
});

/** Answers questions about internet addresses with the lists of well-known websites. */
export class KnownWebsites extends Context.Service<
  KnownWebsites,
  {
    /** The addresses that belong to a well-known website. */
    readonly among: (hosts: readonly string[]) => Effect.Effect<ReadonlySet<string>>;
    /**
     * The famous website whose name this one uses to offer skills, such as stripe.com for
     * "stripe-skills.com". Null when there is none, or when the lists do not agree.
     */
    readonly imitatedBy: (host: string) => Effect.Effect<string | null>;
  }
>()("skill-issue/core/proof/KnownWebsites") {
  static readonly layer: Layer.Layer<KnownWebsites, never, WebsiteLists> = Layer.effect(
    KnownWebsites,
    make
  );
}
