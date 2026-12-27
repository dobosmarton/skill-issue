import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo, LookupFunction } from "node:net";
import * as NodeHttpClient from "@effect/platform-node/NodeHttpClient";
import { it } from "@effect/vitest";
import { Effect, Fiber, Layer, Schema } from "effect";
import { HttpClient } from "effect/http";
import { Persistence } from "effect/persistence";
import { TestClock } from "effect/testing";
import { isPublicAddress, publicOnly } from "../src/core/proof/public-address.ts";
import type { Unanswered } from "../src/core/proof/unanswered.ts";
import { countLinks, WebPages } from "../src/core/proof/web-pages.ts";
import type { Page } from "../src/core/proof/web-pages.ts";
import { failure, pretendInternet } from "./pretend-internet.ts";
import type { Respond } from "./pretend-internet.ts";
import { addresses } from "./test-data.ts";

const PUBLIC_ADDRESS = "93.184.215.14";

const open = (url: string, respond: Respond): Effect.Effect<Page | null, Unanswered> =>
  WebPages.pipe(
    Effect.flatMap((pages) => pages.open(url)),
    Effect.provide(
      WebPages.layerNoDeps.pipe(Layer.provide([pretendInternet(respond), Persistence.layerMemory]))
    )
  );

/** A name server that sends every name to one address. */
const everythingLeadsTo =
  (address: string): LookupFunction =>
  (_host, options, done) => {
    const family = address.includes(":") ? 6 : 4;
    if (options.all) done(null, [{ address, family }]);
    else done(null, address, family);
  };

/** Whether a page would really be opened, for one address in the test data. */
const isOpened = Effect.fnUntraced(function* ({
  website,
  resolvesTo = PUBLIC_ADDRESS,
  redirectsTo,
}: (typeof addresses)[number]): Effect.fn.Return<boolean> {
  const connect = publicOnly(everythingLeadsTo(resolvesTo));
  const respond: Respond = ({ url }, { hostname }) => {
    const refusals: Error[] = [];
    connect(hostname, {}, (error) => error && refusals.push(error));
    if (refusals[0]) return refusals[0];
    if (redirectsTo !== undefined && !url.startsWith(redirectsTo)) {
      return new Response("", { status: 302, headers: { location: redirectsTo } });
    }
    return new Response("welcome");
  };
  const address = website.includes("://") ? website : `https://${website}`;
  const page = yield* open(address, respond).pipe(Effect.orElseSucceed(() => null));
  return page !== null;
});

it.effect("addresses: only public websites are opened, also after a redirect", () =>
  Effect.gen(function* () {
    const results = yield* Effect.forEach(addresses, (one) =>
      isOpened(one).pipe(Effect.map((opened) => ({ ...one, opened })))
    );
    assert.deepEqual(
      results.filter((one) => one.opened !== one.isAllowed),
      []
    );
  })
);

it("addresses: anything that is not clearly public is refused", () => {
  const inside = "127.0.0.1 10.1.2.3 100.64.0.1 169.254.169.254 0.0.0.0 224.0.0.1 255.255.255.255";
  const inside6 = "::1 :: fe80::1 fd00::1 ::ffff:10.0.0.1 64:ff9b::a00:1 2002:a00:1:: 2001:db8::1";
  const all = [...inside.split(" "), ...inside6.split(" "), "", "example.com"];
  assert.deepEqual(all.filter(isPublicAddress), []);
  assert.ok(isPublicAddress(PUBLIC_ADDRESS));
  assert.ok(isPublicAddress("2606:4700::6810:84e5"));
});

it.live("addresses: a name that leads to this computer never gets a connection", () =>
  Effect.gen(function* () {
    let visits = 0;
    const server = createServer((_request, response) => {
      visits += 1;
      response.end("secret");
    });
    yield* Effect.acquireRelease(
      Effect.promise(() => new Promise<void>((done) => server.listen(0, "127.0.0.1", done))),
      () => Effect.sync(() => server.close())
    );
    // Only the port is needed here, and a server that listens on a port has one.
    const { port } = Schema.decodeUnknownSync(Schema.Struct({ port: Schema.Int }))(
      server.address() satisfies AddressInfo | string | null
    );
    const visit = (lookup: LookupFunction): Effect.Effect<boolean> =>
      HttpClient.get(`http://inside.example.com:${port}/`).pipe(
        Effect.flatMap((response) => response.text),
        Effect.provide(NodeHttpClient.layerNodeHttpOptions({ lookup })),
        Effect.isSuccess
      );
    const here = everythingLeadsTo("127.0.0.1");
    assert.equal(yield* visit(here), true);
    assert.equal(yield* visit(publicOnly(here)), false);
    assert.equal(visits, 1);
  }).pipe(Effect.scoped)
);

it.effect("pages: only the number of links to each account is kept", () =>
  Effect.gen(function* () {
    const html =
      '<a href="https://github.com/Acme">x</a> https://github.com/acme/kit ' +
      "https://github.com/orgs/other/repositories https://github.com/features";
    assert.deepEqual(countLinks(html), { acme: 2, other: 1 });
    const page = yield* open("https://acme.com/", ({ url }) =>
      url.startsWith("https://www.")
        ? new Response(html)
        : new Response("", { status: 301, headers: { location: "https://www.acme.com/en" } })
    );
    assert.deepEqual(page, { endsAt: "acme.com", links: { acme: 2, other: 1 } });
  })
);

it.effect("pages: a missing page is an answer, a broken server is not", () =>
  Effect.gen(function* () {
    const link = "https://github.com/acme";
    const missing = yield* open("https://acme.com/", () => new Response(link, { status: 404 }));
    assert.deepEqual(missing, { endsAt: "acme.com", links: {} });
    assert.equal(yield* open("https://docs.acme.com/", () => failure("ENOTFOUND")), null);
    const broken = open("https://acme.com/", () => new Response("", { status: 503 }));
    assert.equal((yield* Effect.flip(broken))._tag, "Unanswered");
  })
);

it.effect("pages: a lost connection is tried once more, and is never an answer", () =>
  Effect.gen(function* () {
    let visits = 0;
    const refuseUntil =
      (visit: number): Respond =>
      () => {
        visits += 1;
        return visits < visit ? failure("ECONNREFUSED") : new Response("https://github.com/acme");
      };
    const opening = yield* open("https://acme.com/", refuseUntil(2)).pipe(Effect.forkChild);
    yield* TestClock.adjust("1 second");
    assert.deepEqual((yield* Fiber.join(opening))?.links, { acme: 1 });
    visits = 0;
    const refused = yield* open("https://acme.com/", refuseUntil(9)).pipe(
      Effect.flip,
      Effect.forkChild
    );
    yield* TestClock.adjust("1 second");
    assert.match((yield* Fiber.join(refused)).message, /ECONNREFUSED/);
    assert.equal(visits, 2);
  })
);

it.effect("pages: a page that may not exist is given up on sooner", () =>
  Effect.gen(function* () {
    const silent = Layer.succeed(
      HttpClient.HttpClient,
      HttpClient.make(() => Effect.never)
    );
    const layer = WebPages.layerNoDeps.pipe(Layer.provide([silent, Persistence.layerMemory]));
    const pages = yield* WebPages.pipe(Effect.provide(layer));
    const opening = yield* pages.open("https://acme.com/").pipe(Effect.flip, Effect.forkChild);
    const guessing = yield* pages
      .tryOpen("https://dev.acme.com/")
      .pipe(Effect.flip, Effect.forkChild);
    yield* TestClock.adjust("4 seconds");
    assert.equal((yield* Fiber.join(guessing))._tag, "Unanswered");
    assert.equal(opening.pollUnsafe(), undefined);
    yield* TestClock.adjust("3 seconds");
    assert.equal((yield* Fiber.join(opening))._tag, "Unanswered");
  })
);

it.effect("pages: of a very large page only the beginning is read", () =>
  Effect.gen(function* () {
    const filler = new TextEncoder().encode(" ".repeat(1_000_000));
    const link = (name: string): Uint8Array =>
      new TextEncoder().encode(`https://github.com/${name} `);
    const parts = [link("first"), filler, filler, filler, filler, link("last")];
    const page = yield* open("https://acme.com/", () => {
      const body = new ReadableStream<Uint8Array>({
        start: (controller): void => {
          parts.forEach((part) => controller.enqueue(part));
          controller.close();
        },
      });
      return new Response(body);
    });
    assert.deepEqual(page?.links, { first: 1 });
  })
);
