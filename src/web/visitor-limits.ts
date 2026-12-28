import { Effect, Layer, Option, Result } from "effect";
import type { HttpServerRequest } from "effect/http";
import { IpNetwork, NetAddress } from "effect/net";
import { RateLimiter } from "effect/persistence";
import { TooManyChecks } from "./api.ts";
import { TOO_MANY_CHECKS } from "./too-many-checks.ts";

const WINDOW = "10 minutes";
/** How often one visitor may ask. A check can cost a review, so it is allowed less often. */
const LIMITS = { find: 40, check: 30 };

/** One visitor usually has this whole range of IPv6 addresses. */
const IPV6_VISITOR_BITS = 64;

export const toVisitor = (address: string): string =>
  NetAddress.ipFromString(address).pipe(
    Result.flatMap((ip) =>
      NetAddress.isIpv6Address(ip)
        ? Result.map(IpNetwork.fromAddress(ip, IPV6_VISITOR_BITS), IpNetwork.format)
        : Result.succeed(address)
    ),
    Result.getOrElse(() => address)
  );

/** Counts one question from this visitor, and fails when there were too many. */
export const takeTurn = (
  limiter: RateLimiter.RateLimiter,
  question: keyof typeof LIMITS,
  { remoteAddress }: HttpServerRequest.HttpServerRequest
): Effect.Effect<void, TooManyChecks> => {
  const visitor = toVisitor(Option.getOrElse(remoteAddress, () => "unknown"));
  const key = `${question} ${visitor}`;
  return limiter
    .consume({ key, limit: LIMITS[question], window: WINDOW, onExceeded: "fail" })
    .pipe(Effect.mapError(() => new TooManyChecks({ message: TOO_MANY_CHECKS })));
};

/** Counts in memory, so every running copy of the website counts for itself. */
export const memoryLimiter: Layer.Layer<RateLimiter.RateLimiter> = RateLimiter.layer.pipe(
  Layer.provide(RateLimiter.layerStoreMemory)
);
