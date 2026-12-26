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

/** Accepts "owner/repo" and the usual GitHub address forms. */
export const toSlug = (source: string): string | null =>
  SHORT_FORM.exec(source)?.[1] ?? GITHUB_ADDRESS.exec(source)?.[1] ?? null;
