import { resolve4 } from "node:dns/promises";
import { Context, Effect, Layer, Schema } from "effect";
import type { Persistence } from "effect/persistence";
import { codeOf } from "./node-error.ts";
import { remembered } from "./remembered.ts";
import { Unanswered } from "./unanswered.ts";

const SOURCE = "DNS";
const TIMEOUT = "5 seconds";
const NO_ADDRESS = new Set(["ENOTFOUND", "ENODATA"]);

const hasAddress = (host: string): Effect.Effect<boolean, Unanswered> =>
  Effect.tryPromise({
    try: () => resolve4(host),
    catch: (error) => new Unanswered({ source: SOURCE, reason: codeOf(error) || String(error) }),
  }).pipe(
    Effect.map((addresses) => addresses.length > 0),
    Effect.catchIf(
      ({ reason }) => NO_ADDRESS.has(reason),
      () => Effect.succeed(false)
    ),
    Effect.timeoutOrElse({
      duration: TIMEOUT,
      orElse: () => Effect.fail(new Unanswered({ source: SOURCE, reason: "it took too long" })),
    })
  );

/** Tells whether a name leads to a computer. */
export class HostNames extends Context.Service<
  HostNames,
  { readonly hasAddress: (host: string) => Effect.Effect<boolean, Unanswered> }
>()("skill-issue/core/proof/HostNames") {
  static readonly layer: Layer.Layer<HostNames, never, Persistence.Persistence> = Layer.effect(
    HostNames,
    remembered(SOURCE, Schema.Boolean, hasAddress).pipe(Effect.map((ask) => ({ hasAddress: ask })))
  );
}
