import * as NodeHttpClient from "@effect/platform-node/NodeHttpClient";
import { Context, Effect, Layer, Schedule, Schema, Stream } from "effect";
import type { Duration } from "effect";
import { HttpClient, HttpClientError, HttpClientRequest, HttpClientResponse } from "effect/http";
import type { Persistence } from "effect/persistence";
import { codeOf } from "./node-error.ts";
import { NOT_PUBLIC, publicOnly } from "./public-address.ts";
import { remembered } from "./remembered.ts";
import { Unanswered } from "./unanswered.ts";
import { plainHostOf, publicUrl } from "./website.ts";

const Page = Schema.Struct({
  /** The host that answers in the end, after all redirects. */
  endsAt: Schema.String,
  /** How often the page links to each GitHub account. */
  links: Schema.Record(Schema.String, Schema.Finite),
});
export type Page = typeof Page.Type;
/** Null when there is no such page. */
const Answer = Schema.NullOr(Page);
export type Open = (url: string) => Effect.Effect<Page | null, Unanswered>;

const SOURCE = "web pages";
const TIMEOUT = "6 seconds";
/** Some websites never answer for a subdomain they do not use, instead of refusing it. */
const SHORT_TIMEOUT = "3 seconds";
const RETRY_AFTER = "300 millis";
const MAX_SIZE = "3 MiB";
const MAX_REDIRECTS = 5;
const MAX_ACCOUNTS = 100;
const HEADERS = {
  "user-agent": "Mozilla/5.0 (compatible; publisher-check/1.0)",
  accept: "text/html,text/plain,application/json",
  "accept-encoding": "identity",
};
/**
 * There is no such name, or whoever answers cannot show that the name is theirs. A refused
 * connection is not in this list, because busy websites refuse them for a while.
 */
const NO_PAGE = new Set([
  NOT_PUBLIC,
  "ENOTFOUND",
  "ERR_TLS_CERT_ALTNAME_INVALID",
  "CERT_HAS_EXPIRED",
  "DEPTH_ZERO_SELF_SIGNED_CERT",
  "SELF_SIGNED_CERT_IN_CHAIN",
  "UNABLE_TO_VERIFY_LEAF_SIGNATURE",
]);

const ACCOUNT_LINK = /github\.com\/(?:orgs\/)?([a-z0-9][a-z0-9-]*)/gi;
/** Pages of GitHub itself, such as github.com/features. */
const NOT_ACCOUNTS = new Set(
  [
    "about apps collections contact customer-stories en enterprise explore features issues join",
    "login marketplace new notifications organizations orgs pricing pulls readme resources search",
    "security services settings signup site solutions sponsors team topics trending",
  ].flatMap((line) => line.split(" "))
);

/** The accounts that a page links to most. */
export const countLinks = (text: string): Page["links"] => {
  const accounts = [...text.matchAll(ACCOUNT_LINK)]
    .map((match) => match[1]?.toLowerCase() ?? "")
    .filter((account) => !NOT_ACCOUNTS.has(account));
  const counts = [...Map.groupBy(accounts, (account) => account)].map(
    ([account, found]) => [account, found.length] as const
  );
  return Object.fromEntries(counts.toSorted((a, b) => b[1] - a[1]).slice(0, MAX_ACCOUNTS));
};

const refused = (request: HttpClientRequest.HttpClientRequest): HttpClientError.HttpClientError =>
  new HttpClientError.HttpClientError({
    reason: new HttpClientError.InvalidUrlError({ request, description: "not a public website" }),
  });

/** Checks every address, also the ones that a page redirects to. */
const publicWebsitesOnly = (client: HttpClient.HttpClient): HttpClient.HttpClient =>
  client.pipe(
    HttpClient.transform((response, request) =>
      publicUrl(request.url) === null ? Effect.fail(refused(request)) : response
    ),
    HttpClient.followRedirects(MAX_REDIRECTS)
  );

/** A page that is larger than the limit is read up to there. */
const readText = (
  response: HttpClientResponse.HttpClientResponse
): Effect.Effect<string, HttpClientError.HttpClientError> =>
  Stream.limitBytes(response.stream, MAX_SIZE, () => Stream.empty).pipe(
    Stream.decodeText(),
    Stream.mkString
  );

const isNoPage = ({ reason, cause }: HttpClientError.HttpClientError): boolean =>
  reason._tag === "InvalidUrlError" || NO_PAGE.has(codeOf(cause));

const isLostConnection = (error: HttpClientError.HttpClientError | Unanswered): boolean =>
  error._tag === "HttpClientError" && !isNoPage(error);

const noAnswer = (url: string, reason: string): Unanswered =>
  new Unanswered({ source: SOURCE, reason: `${url}: ${reason}` });

/** What an error page links to says nothing about the website. */
const readLinks = (
  url: string,
  response: HttpClientResponse.HttpClientResponse
): Effect.Effect<Page["links"], HttpClientError.HttpClientError | Unanswered> =>
  HttpClientResponse.matchStatus(response, {
    "2xx": (found) => readText(found).pipe(Effect.map(countLinks)),
    "5xx": ({ status }) => Effect.fail(noAnswer(url, `it answers ${status}`)),
    orElse: () => Effect.succeed({}),
  });

const openPage = Effect.fnUntraced(
  function* (client: HttpClient.HttpClient, url: string) {
    const response = yield* client.execute(HttpClientRequest.get(url, { headers: HEADERS }));
    const links = yield* readLinks(url, response);
    const endsAt = plainHostOf(response.url);
    return endsAt === null ? null : { endsAt, links };
  },
  Effect.retry({ times: 1, while: isLostConnection, schedule: Schedule.spaced(RETRY_AFTER) }),
  (page, _client, url) =>
    Effect.catchTag(page, "HttpClientError", (error) =>
      isNoPage(error)
        ? Effect.succeed(null)
        : Effect.fail(noAnswer(url, codeOf(error.cause) || error.message))
    )
);

const openWithin =
  (client: HttpClient.HttpClient, timeout: Duration.Input): Open =>
  (url) =>
    openPage(client, url).pipe(
      Effect.timeoutOrElse({
        duration: timeout,
        orElse: () => Effect.fail(noAnswer(url, "it took too long")),
      })
    );

const make = Effect.gen(function* () {
  const client = publicWebsitesOnly(yield* HttpClient.HttpClient);
  return {
    open: yield* remembered(SOURCE, Answer, openWithin(client, TIMEOUT)),
    tryOpen: yield* remembered(SOURCE, Answer, openWithin(client, SHORT_TIMEOUT)),
  };
});

/**
 * Opens pages of websites that somebody else wrote down. Only the public web is reached, and only
 * the number of links to GitHub accounts leaves here, never the text of a page.
 */
export class WebPages extends Context.Service<
  WebPages,
  {
    readonly open: Open;
    /** For a page that may well not exist, or that matters little: gives up sooner. */
    readonly tryOpen: Open;
  }
>()("skill-issue/core/proof/WebPages") {
  static readonly layerNoDeps: Layer.Layer<
    WebPages,
    never,
    HttpClient.HttpClient | Persistence.Persistence
  > = Layer.effect(WebPages, make);

  static readonly layer: Layer.Layer<WebPages, never, Persistence.Persistence> =
    WebPages.layerNoDeps.pipe(
      Layer.provide(NodeHttpClient.layerNodeHttpOptions({ lookup: publicOnly() }))
    );
}
