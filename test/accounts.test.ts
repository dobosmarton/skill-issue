import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { Effect, Layer, Redacted } from "effect";
import { Persistence } from "effect/persistence";
import { Accounts } from "../src/core/accounts.ts";
import type { Owner } from "../src/core/accounts.ts";
import type { Unanswered } from "../src/core/proof/unanswered.ts";
import { pretendInternet } from "./pretend-internet.ts";

type Answers = Readonly<Record<string, object>>;

/** Answers like GitHub does. Every address that is not listed does not exist. */
const pretendGitHub = (answers: Answers, asked: string[] = []): Layer.Layer<Accounts> => {
  const github = pretendInternet((request, { pathname }) => {
    asked.push(`${pathname} ${request.headers["authorization"] ?? "anonymous"}`);
    const answer = answers[pathname];
    return answer ? Response.json(answer) : new Response("", { status: 404 });
  });
  return Accounts.layer({ token: Redacted.make("secret") }).pipe(
    Layer.provide([github, Persistence.layerMemory])
  );
};

const PROFILE = { created_at: "2019-05-04T00:00:00Z", followers: 12 };
const ownedBy = (login: string, type: string): object => ({
  owner: { login, type },
  stargazers_count: 3,
});
const organisation = (profile: object): Answers => ({
  "/repos/team/kit": ownedBy("team", "Organization"),
  "/orgs/team": { ...PROFILE, ...profile },
});

const ownerIn = (answers: Answers, slug = "team/kit"): Effect.Effect<Owner, Unanswered> =>
  Accounts.pipe(
    Effect.flatMap((accounts) => accounts.ownerOf(slug)),
    Effect.provide(pretendGitHub(answers))
  );

it.effect("accounts: the profile is passed on the way it was filled in", () =>
  Effect.gen(function* () {
    const full = yield* ownerIn(
      organisation({ name: "Acme, Inc.", blog: "https://acme.com/oss", is_verified: true })
    );
    assert.deepEqual(full, {
      account: {
        login: "team",
        name: "Acme, Inc.",
        isPersonal: false,
        homepage: "https://acme.com/oss",
        isWebsiteProven: true,
      },
      standing: { since: "2019-05-04T00:00:00Z", followers: 12, stars: 3 },
    });
  })
);

it.effect("accounts: what is not filled in is not known, and proves nothing", () =>
  Effect.gen(function* () {
    const { account } = yield* ownerIn(organisation({ name: null, blog: "" }));
    assert.deepEqual(
      [account.name, account.homepage, account.isWebsiteProven],
      [null, null, false]
    );
  })
);

it.effect("accounts: the owner of a moved repository is the one who has it now", () =>
  Effect.gen(function* () {
    const { account } = yield* ownerIn({
      "/repos/team/kit": ownedBy("bob", "User"),
      "/users/bob": PROFILE,
    });
    assert.deepEqual([account.login, account.isPersonal], ["bob", true]);
  })
);

it.effect("accounts: a missing repository or a strange name is not an answer", () =>
  Effect.gen(function* () {
    assert.equal((yield* Effect.flip(ownerIn({})))._tag, "Unanswered");
    const { reason } = yield* Effect.flip(ownerIn({}, "../orgs/acme"));
    assert.equal(reason, "not a repository name");
  })
);

it.effect("accounts: GitHub is asked once, with the token", () => {
  const asked: string[] = [];
  return Effect.gen(function* () {
    const accounts = yield* Accounts;
    yield* accounts.ownerOf("team/kit");
    yield* accounts.ownerOf("Team/Kit");
    assert.deepEqual(asked, ["/repos/team/kit Bearer secret", "/orgs/team Bearer secret"]);
  }).pipe(Effect.provide(pretendGitHub(organisation({}), asked)));
});
