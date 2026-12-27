import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { Effect, Layer } from "effect";
import { HttpClient, HttpClientResponse } from "effect/http";
import { Accounts, describeAccount, relationTo } from "../src/core/accounts.ts";
import type { Account, AccountUnavailable } from "../src/core/accounts.ts";
import { ACME } from "./fixture.ts";

type Answers = Readonly<Record<string, object>>;

/** Answers like GitHub does. Every address that is not listed does not exist. */
const pretendGitHub = (answers: Answers, asked: string[] = []): Layer.Layer<Accounts> => {
  const client = HttpClient.make((request, url) => {
    asked.push(`${url.pathname} ${request.headers["authorization"] ?? "anonymous"}`);
    const answer = answers[url.pathname];
    const response = answer ? Response.json(answer) : new Response("", { status: 404 });
    return Effect.succeed(HttpClientResponse.fromWeb(request, response));
  });
  return Accounts.layer({ token: "secret" }).pipe(
    Layer.provide(Layer.succeed(HttpClient.HttpClient, client))
  );
};

const organisation = (profile: object): Answers => ({
  "/repos/team/kit": { owner: { login: "team", type: "Organization" } },
  "/orgs/team": profile,
});

const ownerIn = (answers: Answers, slug = "team/kit"): Effect.Effect<Account, AccountUnavailable> =>
  Effect.gen(function* () {
    return yield* (yield* Accounts).ownerOf(slug);
  }).pipe(Effect.provide(pretendGitHub(answers)));

it.effect("accounts: a proven website of the company makes it the company's own", () =>
  Effect.gen(function* () {
    const account = yield* ownerIn(
      organisation({ blog: "https://www.acme.com", is_verified: true })
    );
    assert.equal(relationTo(ACME, account), "own");
  })
);

it.effect("accounts: a website without proof is only a claim", () =>
  Effect.gen(function* () {
    const account = yield* ownerIn(organisation({ blog: "acme.com", is_verified: false }));
    assert.equal(relationTo(ACME, account), "claimed");
  })
);

it.effect("accounts: another website or a personal account is someone else", () =>
  Effect.gen(function* () {
    const other = yield* ownerIn(organisation({ blog: "https://acme.com.evil.example" }));
    assert.equal(relationTo(ACME, other), "unrelated");
    assert.match(describeAccount(other), /whose website is acme\.com\.evil\.example/);
    const person = yield* ownerIn({ "/repos/team/kit": { owner: { login: "bob", type: "User" } } });
    assert.equal(relationTo(ACME, person), "unrelated");
    assert.equal(describeAccount(person), "bob, a personal account");
  })
);

it.effect("accounts: no website, or one that everyone can have, says nothing", () =>
  Effect.gen(function* () {
    const websites = [null, "", "https://acme.github.io", "https://github.com/acme"];
    const accounts = yield* Effect.forEach(websites, (blog) => ownerIn(organisation({ blog })));
    const relations = accounts.map((account) => relationTo(ACME, account));
    assert.deepEqual(relations, ["unclear", "unclear", "unclear", "unclear"]);
  })
);

it.effect("accounts: the profile is passed on the way it was filled in", () =>
  Effect.gen(function* () {
    const full = yield* ownerIn(organisation({ name: "Acme, Inc.", blog: "https://acme.com/oss" }));
    assert.deepEqual([full.name, full.homepage], ["Acme, Inc.", "https://acme.com/oss"]);
    const empty = yield* ownerIn(organisation({ name: null, blog: "" }));
    assert.deepEqual([empty.name, empty.homepage], [null, null]);
  })
);

it.effect("accounts: a missing repository or a strange name is not an answer", () =>
  Effect.gen(function* () {
    assert.equal((yield* Effect.flip(ownerIn({}))).name, "AccountUnavailable");
    const { reason } = yield* Effect.flip(ownerIn({}, "../orgs/acme"));
    assert.equal(reason, "not a repository name");
  })
);

it.effect("accounts: GitHub is asked once, with the token", () => {
  const asked: string[] = [];
  const github = pretendGitHub(organisation({ blog: "acme.com" }), asked);
  return Effect.gen(function* () {
    const accounts = yield* Accounts;
    yield* accounts.ownerOf("team/kit");
    yield* accounts.ownerOf("Team/Kit");
    assert.deepEqual(asked, ["/repos/team/kit Bearer secret", "/orgs/team Bearer secret"]);
  }).pipe(Effect.provide(github));
});
