/**
 * Checks that every GitHub account in data/publishers.json belongs to the company listed.
 * Proof is either a link from the company's own website, or GitHub's verified-domain mark together
 * with one of the company's domains. Uses the `gh` CLI.
 */
import * as NodeRuntime from "@effect/platform-node/NodeRuntime";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { Console, Effect, Schema } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";
import { ownsHost, Registry } from "../src/core/registry.ts";
import type { Publisher } from "../src/core/registry.ts";

const Organization = Schema.fromJsonString(
  Schema.Struct({
    is_verified: Schema.optionalKey(Schema.Boolean),
    blog: Schema.optionalKey(Schema.NullOr(Schema.String)),
  })
);

const SITE_TIMEOUT = "20 seconds";
const SITE_CONCURRENCY = 4;
const ACCOUNT_CONCURRENCY = 8;

const siteLinksTo = (site: string, owner: string): Effect.Effect<boolean> =>
  Effect.tryPromise(async (signal) => {
    const headers = { "User-Agent": "Mozilla/5.0" };
    const response = await fetch(`https://${site}`, { headers, signal });
    const html = response.ok ? await response.text() : "";
    return new RegExp(`github\\.com/${owner}(?![A-Za-z0-9-])`, "i").test(html);
  }).pipe(
    Effect.timeout(SITE_TIMEOUT),
    Effect.retry({ times: 1 }),
    Effect.orElseSucceed(() => false)
  );

const hostOf = (address: string): string =>
  URL.parse(address.includes("://") ? address : `https://${address}`)?.hostname ?? "";

const hasVerifiedDomain = Effect.fnUntraced(
  function* (owner: string, publisher: Publisher) {
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
    const output = yield* spawner.string(ChildProcess.make("gh", ["api", `orgs/${owner}`]));
    const { is_verified, blog } = yield* Schema.decodeUnknownEffect(Organization)(output);
    return is_verified === true && ownsHost(publisher, hostOf(blog ?? ""));
  },
  Effect.orElseSucceed(() => false)
);

const isProved = Effect.fnUntraced(function* (
  publisher: Publisher,
  owner: string
): Effect.fn.Return<boolean, never, ChildProcessSpawner.ChildProcessSpawner> {
  const linkedFrom = yield* Effect.filter(publisher.sites, (site) => siteLinksTo(site, owner), {
    concurrency: SITE_CONCURRENCY,
  });
  const isVerified = yield* hasVerifiedDomain(owner, publisher);
  const proof = [
    ...linkedFrom.map((site) => `linked from ${site}`),
    ...(isVerified ? ["verified domain on GitHub"] : []),
  ];
  const [status, reason] = proof.length > 0 ? ["ok  ", proof.join("; ")] : ["FAIL", "no proof"];
  yield* Console.log(`${status} ${publisher.name}: ${owner} (${reason})`);
  return proof.length > 0;
});

const program = Effect.gen(function* () {
  const { publishers } = yield* Registry;
  const accounts = publishers.flatMap((publisher) =>
    publisher.owners.map((owner) => ({ publisher, owner }))
  );
  const results = yield* Effect.forEach(
    accounts,
    ({ publisher, owner }) => isProved(publisher, owner),
    { concurrency: ACCOUNT_CONCURRENCY }
  );
  if (results.includes(false)) {
    return yield* Effect.fail(new Error("some accounts have no proof"));
  }
});

NodeRuntime.runMain(
  program.pipe(Effect.provide(Registry.layer), Effect.provide(NodeServices.layer))
);
