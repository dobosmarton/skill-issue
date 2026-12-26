import { Option } from "effect";
import { findInstalls } from "../core/install-command.ts";
import { toSlug } from "../core/source.ts";

/** What someone pasted, once it is clear where it leads. */
export type Link =
  | Readonly<{
      kind: "repository";
      slug: string;
      /** The part of the link after "/tree/": a branch, tag or commit, and then a path. */
      address: string;
      /** Names of the wanted skills. Empty means all of them. */
      names: readonly string[];
    }>
  | Readonly<{ kind: "website"; source: string }>;

const VIEWS = new Set(["tree", "blob", "raw", "blame", "edit", "commits"]);
/** The long way to write a branch or tag, as in links to raw files. */
const FULL_NAME = /^refs\/(?:heads|tags)\//;

const decode = Option.liftThrowable(decodeURIComponent);

const partsOf = ({ pathname }: URL): readonly string[] =>
  pathname
    .split("/")
    .filter(Boolean)
    .map((part) => Option.getOrElse(decode(part), () => part));

const toUrl = (source: string): URL | null =>
  URL.parse(source.includes("://") ? source : `https://${source}`);

const inRepository = (
  [owner, name]: readonly string[],
  address: readonly string[],
  names: readonly string[]
): Link | null => {
  const slug = toSlug(`${owner}/${name}`);
  if (owner === undefined || name === undefined || slug === null) return null;
  return { kind: "repository", slug, address: address.join("/").replace(FULL_NAME, ""), names };
};

const readAddress = (source: string, names: readonly string[]): Link | null => {
  const url = toUrl(source);
  const parts = url ? partsOf(url) : [];
  switch (url?.hostname.replace(/^www\./, "")) {
    case "github.com":
      return inRepository(parts, VIEWS.has(parts[2] ?? "") ? parts.slice(3) : [], names);
    case "raw.githubusercontent.com":
      return inRepository(parts, parts.slice(2), names);
    case "skills.sh":
      return inRepository(parts, [], parts[2] ? [parts[2]] : names);
    default:
      return url?.hostname.includes(".") ? { kind: "website", source } : null;
  }
};

/** Reads a link to GitHub or skills.sh, "owner/repo", or a whole install command. */
export const parseLink = (pasted: string): Link | null => {
  const text = pasted.trim();
  const { source, skills: names } = findInstalls(text)[0] ?? { source: text, skills: [] };
  if (source === "" || /\s/.test(source)) return null;
  const slug = toSlug(source);
  const isAddress = source.includes("://") || /^(?:www\.|raw\.)?[\w-]+\.(?:com|sh)\//i.test(source);
  if (slug !== null && !isAddress) return { kind: "repository", slug, address: "", names };
  return readAddress(source, names);
};
