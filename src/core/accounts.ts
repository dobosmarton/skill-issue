import { Cache, Context, Effect, Exit, Layer, Schema } from "effect";
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http";
import { ownsHost } from "./registry.ts";
import type { Publisher } from "./registry.ts";
import { hostOf, isSlug } from "./source.ts";

/** The owner of a repository, as GitHub knows it. */
export type Account = Readonly<{
  login: string;
  /** The name on its profile. Anyone can fill in any name. */
  name: string | null;
  isPersonal: boolean;
  /** The address on its profile, exactly as it was filled in. */
  homepage: string | null;
  /** Anyone can fill in any website, so without proof this is only what the account says. */
  website: string | null;
  isWebsiteProven: boolean;
}>;

/** What an account has to do with a company. */
export type Relation = "own" | "claimed" | "unrelated" | "unclear";

export class AccountUnavailable extends Schema.TaggedError<AccountUnavailable>()(
  "AccountUnavailable",
  { reason: Schema.String }
) {
  override get message(): string {
    return this.reason;
  }
}

type Options = Readonly<{
  /** Without one, GitHub answers 60 questions an hour. */
  token?: string;
}>;

const GITHUB = "https://api.github.com";
const TIMEOUT = "5 seconds";
const MAX_REMEMBERED = 1_000;
const REMEMBER_FOR = "1 hour";
const RETRY_AFTER = "1 minute";
/** Everyone can have a page there, so it says nothing about who someone is. */
const SHARED_HOST = /(^|\.)github\.(com|io)$/;

const NO_PROFILE = { name: null, homepage: null, website: null, isWebsiteProven: false };

const RepositoryAnswer = Schema.Struct({
  owner: Schema.Struct({ login: Schema.String, type: Schema.String }),
});
const OrganisationAnswer = Schema.Struct({
  name: Schema.optionalKey(Schema.NullOr(Schema.String)),
  blog: Schema.optionalKey(Schema.NullOr(Schema.String)),
  /** GitHub sets this only while the website on the profile is one that was proven. */
  is_verified: Schema.optionalKey(Schema.Boolean),
});

const websiteOf = ({ blog }: typeof OrganisationAnswer.Type): string | null => {
  const host = hostOf(blog ?? "");
  return host === null || SHARED_HOST.test(host) ? null : host;
};

const unavailable = (error: Error): AccountUnavailable =>
  new AccountUnavailable({ reason: error.message });

const findOwner = Effect.fnUntraced(
  function* (client: HttpClient.HttpClient, slug: string) {
    if (!isSlug(slug)) return yield* new AccountUnavailable({ reason: "not a repository name" });
    // Asking for the repository, not the name, also finds the owner of one that has moved.
    const { owner } = yield* client
      .get(`/repos/${slug}`)
      .pipe(Effect.flatMap(HttpClientResponse.schemaBodyJson(RepositoryAnswer)));
    const { login, type } = owner;
    if (type !== "Organization") return { ...NO_PROFILE, login, isPersonal: true };
    const organisation = yield* client
      .get(`/orgs/${login}`)
      .pipe(Effect.flatMap(HttpClientResponse.schemaBodyJson(OrganisationAnswer)));
    return {
      login,
      name: organisation.name ?? null,
      isPersonal: false,
      homepage: organisation.blog || null,
      website: websiteOf(organisation),
      isWebsiteProven: organisation.is_verified === true,
    };
  },
  Effect.timeout(TIMEOUT),
  Effect.mapError(unavailable)
);

const make = Effect.fnUntraced(function* ({
  token,
}: Options): Effect.fn.Return<Accounts["Service"], never, HttpClient.HttpClient> {
  const identify =
    token === undefined ? HttpClientRequest.acceptJson : HttpClientRequest.bearerToken(token);
  const client = (yield* HttpClient.HttpClient).pipe(
    HttpClient.mapRequest(HttpClientRequest.prependUrl(GITHUB)),
    HttpClient.mapRequest(identify),
    HttpClient.filterStatusOk
  );
  const owners = yield* Cache.makeWith((slug: string) => findOwner(client, slug), {
    capacity: MAX_REMEMBERED,
    timeToLive: (exit) => (Exit.isSuccess(exit) ? REMEMBER_FOR : RETRY_AFTER),
  });
  return { ownerOf: (slug) => Cache.get(owners, slug.toLowerCase()) };
});

/** Tells who is behind a GitHub repository. */
export class Accounts extends Context.Service<
  Accounts,
  { readonly ownerOf: (slug: string) => Effect.Effect<Account, AccountUnavailable> }
>()("skill-issue/core/Accounts") {
  static readonly layer = (
    options: Options = {}
  ): Layer.Layer<Accounts, never, HttpClient.HttpClient> => Layer.effect(Accounts, make(options));
}

export const relationTo = (
  publisher: Publisher,
  { isPersonal, website, isWebsiteProven }: Account
): Relation => {
  if (isPersonal) return "unrelated";
  if (website === null) return "unclear";
  if (!ownsHost(publisher, website)) return "unrelated";
  return isWebsiteProven ? "own" : "claimed";
};

export const describeAccount = ({
  login,
  isPersonal,
  website,
  isWebsiteProven,
}: Account): string => {
  if (isPersonal) return `${login}, a personal account`;
  if (website === null) return `${login}, an organisation`;
  return isWebsiteProven
    ? `${login}, an organisation that is proven to own ${website}`
    : `${login}, an organisation whose website is ${website}`;
};
