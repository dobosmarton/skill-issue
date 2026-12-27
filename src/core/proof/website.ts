import { getDomain, parse } from "tldts";
import { hostOf } from "../source.ts";
import { compact } from "./company-name.ts";
import type { CompanyName } from "./company-name.ts";

/** Everyone can have a page there, so having one is not owning the website. */
const SHARED = new Set(
  [
    "github.com gitlab.com npmjs.com x.com twitter.com linkedin.com facebook.com instagram.com",
    "bsky.app t.me discord.gg reddit.com youtube.com medium.com substack.com tumblr.com",
    "wordpress.com linktr.ee",
  ].flatMap((line) => line.split(" "))
);
/** Counts "someone.github.io" as a website of its own, because everyone can get one. */
const WITH_HOSTING_SERVICES = { allowPrivateDomains: true };

/** "docs.stripe.com" belongs to "stripe.com". Null when nobody can own it, such as "co.uk". */
export const websiteOf = (host: string | null): string | null =>
  host === null ? null : getDomain(host, WITH_HOSTING_SERVICES);

/** The host in an address, without the "www." that leads to the same place. */
export const plainHostOf = (address: string | null): string | null =>
  hostOf(address ?? "")?.replace(/^www\./, "") ?? null;

export const frontPageOf = (host: string): string => `https://${host}/`;

export const isShared = (website: string): boolean => SHARED.has(website);

/** What a website is called: "stripe" for "stripe.dev". */
export const labelOf = (website: string): string => compact(website.split(".")[0] ?? "");

/** Whether a website carries the company's name. The ending can be part of it, as in "fly.io". */
export const isNamedAfter = ({ exact, spellings }: CompanyName, website: string): boolean =>
  spellings.has(labelOf(website)) || exact.has(compact(website));

/**
 * An address that somebody else wrote down, if it can be a public website. Numeric addresses,
 * names inside a network, and other services than the web are refused.
 */
export const publicUrl = (address: string): URL | null => {
  const url = URL.parse(address.includes(":") ? address : `https://${address}`);
  if (url === null || !["http:", "https:"].includes(url.protocol)) return null;
  if (url.port !== "" || url.username !== "" || url.password !== "") return null;
  const { isIcann, isPrivate, domain } = parse(url.hostname, WITH_HOSTING_SERVICES);
  return (isIcann || isPrivate) && domain !== null ? url : null;
};
