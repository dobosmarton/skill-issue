import { lookup } from "node:dns";
import type { LookupFunction } from "node:net";
import { Result } from "effect";
import { IpNetwork, NetAddress } from "effect/net";

/** IPv4 ranges that lead to this computer, its network, or nowhere. */
const NOT_PUBLIC_IPV4 = [
  "0.0.0.0/8",
  "10.0.0.0/8",
  "100.64.0.0/10",
  "127.0.0.0/8",
  "169.254.0.0/16",
  "172.16.0.0/12",
  "192.0.0.0/24",
  "192.0.2.0/24",
  "192.88.99.0/24",
  "192.168.0.0/16",
  "198.18.0.0/15",
  "198.51.100.0/24",
  "203.0.113.0/24",
  "224.0.0.0/3",
].map((range) => IpNetwork.fromStringUnsafe(range));
const PUBLIC_IPV6 = IpNetwork.fromStringUnsafe("2000::/3");
/** Parts of it that are for documentation, or that carry an IPv4 address inside. */
const NOT_PUBLIC_IPV6 = ["2001::/23", "2001:db8::/32", "2002::/16", "3fff::/20"].map((range) =>
  IpNetwork.fromStringUnsafe(range)
);

/** The code of the error for a name that leads inside. */
export const NOT_PUBLIC = "ERR_NOT_PUBLIC";

/** Whether an address belongs to the public internet. When in doubt, it does not. */
export const isPublicAddress = (address: string): boolean =>
  Result.match(NetAddress.ipFromString(address), {
    onFailure: () => false,
    onSuccess: (ip) => {
      const isInside = (range: IpNetwork.IpNetwork): boolean => IpNetwork.contains(range, ip);
      return NetAddress.isIpv4Address(ip)
        ? !NOT_PUBLIC_IPV4.some(isInside)
        : isInside(PUBLIC_IPV6) && !NOT_PUBLIC_IPV6.some(isInside);
    },
  });

/**
 * Looks up a name for a connection, and refuses it when it leads inside. This runs for the very
 * address that is then opened, so a name cannot lead elsewhere after it was checked.
 */
export const publicOnly =
  (resolve: LookupFunction = lookup): LookupFunction =>
  (host, options, done) => {
    resolve(host, options, (error, address, family) => {
      const found = Array.isArray(address) ? address.map((one) => one.address) : [address];
      if (error === null && !found.every(isPublicAddress)) {
        const refusal = new Error(`${host} does not lead to the public internet`);
        done(Object.assign(refusal, { code: NOT_PUBLIC }), address, family);
        return;
      }
      done(error, address, family);
    });
  };
