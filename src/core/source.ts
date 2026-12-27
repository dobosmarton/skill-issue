const SHORT_FORM = /^([A-Za-z0-9][A-Za-z0-9-]*\/[A-Za-z0-9._-]+?)(?:\.git)?$/;
const GITHUB_ADDRESS = new RegExp(
  [
    /^(?:https?:\/\/|ssh:\/\/|git\+https:\/\/)?/,
    /(?:git@)?(?:www\.)?github\.com[/:]/,
    /([\w-]+\/[\w.-]+?)/,
    /(?:\.git)?(?:[/#?].*)?$/,
  ]
    .map((part) => part.source)
    .join(""),
  "i"
);

const SLUG = /^[A-Za-z0-9][A-Za-z0-9-]*\/[A-Za-z0-9._-]+$/;

/** Whether this can be the name of a repository. Anything else must not end up in an address. */
export const isSlug = (text: string): boolean => SLUG.test(text);

/** The account in the name of a repository, in lower case. */
export const ownerOf = (slug: string): string => slug.split("/")[0]?.toLowerCase() ?? "";

/** The website in an address with or without "https://". */
export const hostOf = (address: string): string | null => {
  const url = URL.parse(address.includes("://") ? address : `https://${address}`);
  const host = url?.hostname.toLowerCase();
  return host?.includes(".") ? host : null;
};

/** Accepts "owner/repo" and the usual GitHub address forms. */
export const toSlug = (source: string): string | null =>
  SHORT_FORM.exec(source)?.[1] ?? GITHUB_ADDRESS.exec(source)?.[1] ?? null;
