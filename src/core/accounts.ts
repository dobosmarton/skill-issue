import { Context, Effect, Layer, Schedule, Schema } from "effect";
import type { Redacted } from "effect";
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http";
import type { Persistence } from "effect/persistence";
import { remembered } from "./proof/remembered.ts";
import { Unanswered, unansweredBy } from "./proof/unanswered.ts";
import { isSlug } from "./source.ts";

const Account = Schema.Struct({
  login: Schema.String,
  /** The name on its profile. Anyone can fill in any name. */
  name: Schema.NullOr(Schema.String),
  isPersonal: Schema.Boolean,
  /** The website on its profile. Anyone can fill in any address. */
  homepage: Schema.NullOr(Schema.String),
  /** GitHub's own mark: the organisation has shown that it owns that website. */
  isWebsiteProven: Schema.Boolean,
});
/** A GitHub account. */
export type Account = typeof Account.Type;

/** How long it exists and how known it is. Shown to the user, but it never decides anything. */
const Standing = Schema.Struct({
  since: Schema.String,
  followers: Schema.Finite,
  stars: Schema.Finite,
});
export type Standing = typeof Standing.Type;

/** The owner of a repository, as GitHub knows it. */
const Owner = Schema.Struct({ account: Account, standing: Standing });
export type Owner = typeof Owner.Type;

type Options = Readonly<{
  /** Without one, GitHub answers 60 questions an hour. */
  token?: Redacted.Redacted;
}>;
type Services = HttpClient.HttpClient | Persistence.Persistence;

const SOURCE = "GitHub";
const ADDRESS = "https://api.github.com";
const TIMEOUT = "5 seconds";
const RETRY_AFTER = "300 millis";

const RepositoryAnswer = Schema.Struct({
  owner: Schema.Struct({ login: Schema.String, type: Schema.String }),
  stargazers_count: Schema.Finite,
});
const ProfileAnswer = Schema.Struct({
  name: Schema.optionalKey(Schema.NullOr(Schema.String)),
  blog: Schema.optionalKey(Schema.NullOr(Schema.String)),
  created_at: Schema.String,
  followers: Schema.Finite,
  /** Only organisations have it. GitHub sets it while the website is one that was proven. */
  is_verified: Schema.optionalKey(Schema.Boolean),
});

const findOwner = Effect.fnUntraced(
  function* (client: HttpClient.HttpClient, slug: string) {
    // Asking for the repository, not the name, also finds the owner of one that has moved.
    const { owner, stargazers_count: stars } = yield* client
      .get(`/repos/${slug}`)
      .pipe(Effect.flatMap(HttpClientResponse.schemaBodyJson(RepositoryAnswer)));
    const { login, type } = owner;
    const isPersonal = type !== "Organization";
    const profile = yield* client
      .get(`/${isPersonal ? "users" : "orgs"}/${login}`)
      .pipe(Effect.flatMap(HttpClientResponse.schemaBodyJson(ProfileAnswer)));
    const { name = null, blog, created_at: since, followers, is_verified = false } = profile;
    return {
      account: { login, name, isPersonal, homepage: blog || null, isWebsiteProven: is_verified },
      standing: { since, followers, stars },
    };
  },
  Effect.timeout(TIMEOUT),
  Effect.mapError(unansweredBy(SOURCE))
);

const make = Effect.fnUntraced(function* ({ token }: Options) {
  const identify =
    token === undefined ? HttpClientRequest.acceptJson : HttpClientRequest.bearerToken(token);
  const client = (yield* HttpClient.HttpClient).pipe(
    HttpClient.mapRequest(HttpClientRequest.prependUrl(ADDRESS)),
    HttpClient.mapRequest(identify),
    HttpClient.filterStatusOk,
    HttpClient.retryTransient({ times: 1, schedule: Schedule.spaced(RETRY_AFTER) })
  );
  const ask = yield* remembered(SOURCE, Owner, (slug) => findOwner(client, slug));
  return Accounts.of({
    ownerOf: (slug) =>
      isSlug(slug)
        ? ask(slug.toLowerCase())
        : Effect.fail(new Unanswered({ source: SOURCE, reason: "not a repository name" })),
  });
});

/** Tells who is behind a GitHub repository. */
export class Accounts extends Context.Service<
  Accounts,
  { readonly ownerOf: (slug: string) => Effect.Effect<Owner, Unanswered> }
>()("skill-issue/core/Accounts") {
  static readonly layer = (options: Options = {}): Layer.Layer<Accounts, never, Services> =>
    Layer.effect(Accounts, make(options));
}
