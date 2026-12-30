import { Effect, RequestResolver, Schedule } from "effect";
import type { Cause, Redacted, Schema } from "effect";
import { GraphQLClient, GraphQLProtocol, GraphQLResolver } from "effect/graphql";
import type { GraphQLClientError } from "effect/graphql";
import { HttpClient, HttpClientRequest } from "effect/http";
import type { HttpClientError } from "effect/http";
import { RepositoryUnavailable } from "../../core/errors.ts";
import type { FromRepository } from "../../core/errors.ts";
import { Questions } from "./questions.ts";

const ADDRESS = "https://api.github.com";
/** GitHub counts a request as one, however much it asks. Folders take long when there are more. */
const FOLDERS_PER_REQUEST = 50;
const TEXTS_PER_REQUEST = 100;
const RETRY = { times: 1, schedule: Schedule.spaced("300 millis") };
const TIMEOUT = "25 seconds";

const NOT_THERE = "it does not exist, or it is private";
const NO_ANSWER = "GitHub did not answer";

const connect = Effect.fnUntraced(function* (token: Redacted.Redacted) {
  const client = (yield* HttpClient.HttpClient).pipe(
    HttpClient.mapRequest(HttpClientRequest.bearerToken(token)),
    HttpClient.retryTransient(RETRY)
  );
  const protocol = yield* GraphQLProtocol.makeHttp({ url: `${ADDRESS}/graphql` }).pipe(
    Effect.provideService(HttpClient.HttpClient, client)
  );
  const ask = yield* GraphQLClient.make(Questions).pipe(
    Effect.provideService(GraphQLProtocol.GraphQLProtocol, protocol)
  );
  const rest = client.pipe(
    HttpClient.mapRequest(HttpClientRequest.prependUrl(ADDRESS)),
    HttpClient.filterStatusOk
  );
  return { ask, rest };
});

/** GitHub's answers about any repository. */
export type Github = Effect.Success<ReturnType<typeof makeGithub>>;

/** Asks GitHub in the name of whoever the token belongs to. */
export const makeGithub = Effect.fnUntraced(function* (token: Redacted.Redacted) {
  const { ask, rest } = yield* connect(token);
  return {
    ask,
    /** Asked at the same time, these go out together. */
    ref: GraphQLResolver.request(GraphQLResolver.aliased(ask.Ref)),
    folder: GraphQLResolver.request(
      GraphQLResolver.aliased(ask.Folder).pipe(RequestResolver.batchN(FOLDERS_PER_REQUEST))
    ),
    fileText: GraphQLResolver.request(
      GraphQLResolver.aliased(ask.FileText).pipe(RequestResolver.batchN(TEXTS_PER_REQUEST))
    ),
    /** For lists of all files and for files that are not text. */
    rest,
  };
});

type Failure =
  | GraphQLClientError.GraphQLClientError
  | HttpClientError.HttpClientError
  | Schema.SchemaError
  | Cause.TimeoutError;

const isNotThere = (failure: Failure): boolean =>
  failure._tag === "GraphQLClientError" &&
  failure.reason._tag === "ResponseError" &&
  failure.reason.errors.some(({ type }) => type === "NOT_FOUND");

export const notThere = (slug: string): RepositoryUnavailable =>
  new RepositoryUnavailable({ slug, reason: NOT_THERE });

/** Visitors only read that there was no answer. Whoever runs the website has to know why. */
const logReason = (failure: Failure): Effect.Effect<void> =>
  isNotThere(failure) ? Effect.void : Effect.logWarning(`${NO_ANSWER}: ${failure.message}`);

/** Turns everything that can go wrong with a question into `RepositoryUnavailable`. */
export const answerAbout =
  (slug: string) =>
  <A>(asked: Effect.Effect<A, Exclude<Failure, Cause.TimeoutError>>): FromRepository<A> =>
    asked.pipe(
      Effect.timeout(TIMEOUT),
      Effect.tapError(logReason),
      Effect.mapError((failure) =>
        isNotThere(failure)
          ? notThere(slug)
          : new RepositoryUnavailable({ slug, reason: NO_ANSWER })
      )
    );
