import type { Source, Target } from "../api.ts";

/** What the page shows. It stands in the address, so that a result can be shared. */
export type Place = Readonly<{ link?: string; filter?: string }> | Target;

/** The list that something was chosen from. */
export type CameFrom = Readonly<{ place: Place; askedAt?: number | undefined }>;

type Values = Readonly<Record<string, string>>;

/** Keeps every value a text. The router's own way would turn some versions into numbers. */
export const parseQuery = (query: string): Values => Object.fromEntries(new URLSearchParams(query));

export const toQuery = (values: Values): string => {
  const query = new URLSearchParams(values).toString();
  return query && `?${query}`;
};

/** Where a link leads to. If that is a list, a filter shows only a part of it. */
export const placeFor = (link = "", filter = ""): Place =>
  link ? { link, ...(filter && { filter }) } : {};

export const filterOf = (place: Place): string => ("commit" in place ? "" : (place.filter ?? ""));

export const withFilter = (place: Place, filter: string): Place =>
  "commit" in place ? place : placeFor(place.link, filter);

export const readPlace = ({ link, filter, repo, commit, folder = "", kind }: Values): Place => {
  if (repo && commit) return { repo, commit, folder, kind: kind === "plugin" ? "plugin" : "skill" };
  return placeFor(link, filter);
};

/** Leaves out everything else that is known about it. */
export const targetOf = ({ repo, commit, folder, kind }: Target): Target => ({
  repo,
  commit,
  folder,
  kind,
});

/** Leads to exactly this version on GitHub. */
export const linkToSource = ({ repo, commit, folder }: Source): string => {
  const path = folder.split("/").map(encodeURIComponent).join("/");
  return `https://github.com/${repo}/tree/${commit}/${path}`;
};

/** Leads to everything in the same version of the repository. */
export const linkToRepository = (source: Source): string => linkToSource({ ...source, folder: "" });

/** What the field shows, so that it always matches the answer below it. */
export const linkFor = (place: Place): string =>
  "commit" in place ? linkToSource(place) : (place.link ?? "");
