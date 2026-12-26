import { Effect, Option, Result } from "effect";
import { HttpMiddleware } from "effect/http";
import type { HttpServerRequest } from "effect/http";
import { IpNetwork, NetAddress } from "effect/net";
import { RateLimiter } from "effect/persistence";
import { TooManyChecks } from "./api.ts";

const WINDOW = "10 minutes";
/** How often one visitor may ask. A check can cost a review, so it is allowed less often. */
const LIMITS = { find: 40, check: 30 };

/** One visitor usually has this whole range of IPv6 addresses. */
const IPV6_VISITOR_BITS = 64;

/** Addresses that hosting providers use between their proxy and the server. */
const SHARED_IPV4 = IpNetwork.fromStringUnsafe("100.64.0.0/10");
const PRIVATE_IPV6 = IpNetwork.fromStringUnsafe("fc00::/7");

const isInternal = (address: NetAddress.IpAddress): boolean =>
  NetAddress.isLoopback(address) ||
  NetAddress.isLinkLocal(address) ||
  (NetAddress.isIpv4Address(address) && NetAddress.isPrivate(address)) ||
  [SHARED_IPV4, PRIVATE_IPV6].some((range) => IpNetwork.contains(range, address));

/** Finds the visitor's own address when a proxy stands in between. */
export const findVisitor = HttpMiddleware.xForwardedHeaders({ trustedProxies: isInternal });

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
  return limiter.consume({ key, limit: LIMITS[question], window: WINDOW, onExceeded: "fail" }).pipe(
    Effect.mapError(
      () =>
        new TooManyChecks({
          message: "That was a lot of checks. Wait ten minutes and try again.",
        })
    )
  );
};
