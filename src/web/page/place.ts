import type { Target } from "../api.ts";

/** What the page shows. It is kept in the address, so that a result can be shared. */
export type Place =
  | Readonly<{ view: "start" }>
  | Readonly<{ view: "link"; link: string }>
  | Readonly<{ view: "target"; target: Target }>;

export const readPlace = (search: string): Place => {
  const query = new URLSearchParams(search);
  const [link, repo, commit] = ["link", "repo", "commit"].map((name) => query.get(name));
  if (repo && commit) {
    const kind = query.get("kind") === "plugin" ? "plugin" : "skill";
    return { view: "target", target: { repo, commit, folder: query.get("folder") ?? "", kind } };
  }
  return link ? { view: "link", link } : { view: "start" };
};

export const addressOfLink = (link: string): string => `?${new URLSearchParams({ link })}`;

export const addressOfTarget = ({ repo, commit, folder, kind }: Target): string =>
  `?${new URLSearchParams({ repo, commit, folder, kind })}`;

/** The exact version on GitHub that was checked. */
export const sourceOfTarget = ({ repo, commit, folder }: Target): string => {
  const path = folder.split("/").map(encodeURIComponent).join("/");
  return `https://github.com/${repo}/tree/${commit}/${path}`;
};

/** What the field shows, so that it always matches the answer below it. */
export const linkFor = (place: Place): string => {
  if (place.view === "link") return place.link;
  return place.view === "target" ? sourceOfTarget(place.target) : "";
};
