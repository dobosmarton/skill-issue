import type { Target } from "../api.ts";

/** What the page shows. It stands in the address, so that a result can be shared. */
export type Place = Readonly<{ link?: string }> | Target;

type Values = Readonly<Record<string, string>>;

/** Keeps every value a text. The router's own way would turn some versions into numbers. */
export const parseQuery = (query: string): Values => Object.fromEntries(new URLSearchParams(query));

export const toQuery = (values: Values): string => {
  const query = new URLSearchParams(values).toString();
  return query && `?${query}`;
};

export const readPlace = ({ link, repo, commit, folder = "", kind }: Values): Place => {
  if (repo && commit) return { repo, commit, folder, kind: kind === "plugin" ? "plugin" : "skill" };
  return link ? { link } : {};
};

/** Leaves out everything else that is known about it. */
export const targetOf = ({ repo, commit, folder, kind }: Target): Target => ({
  repo,
  commit,
  folder,
  kind,
});

/** The exact version on GitHub that was checked. */
export const sourceOfTarget = ({ repo, commit, folder }: Target): string => {
  const path = folder.split("/").map(encodeURIComponent).join("/");
  return `https://github.com/${repo}/tree/${commit}/${path}`;
};

/** What the field shows, so that it always matches the answer below it. */
export const linkFor = (place: Place): string =>
  "commit" in place ? sourceOfTarget(place) : (place.link ?? "");
