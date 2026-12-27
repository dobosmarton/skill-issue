const MAX_LISTED = 5;

/** "a, b and 3 more", so one long list cannot bury the rest of a message. */
export const listSome = (values: readonly string[]): string => {
  const shown = values.slice(0, MAX_LISTED).join(", ");
  const hidden = values.length - MAX_LISTED;
  return hidden > 0 ? `${shown} and ${hidden} more` : shown;
};

const LIST = new Intl.ListFormat("en-GB", { type: "conjunction" });

/** "a, b and c". */
export const joinWords = (values: readonly string[]): string => LIST.format(values);

const NUMBER = new Intl.NumberFormat("en-GB");

/** "1 file" or "2,000 files". */
export const count = (amount: number, noun: string): string =>
  `${NUMBER.format(amount)} ${noun}${amount === 1 ? "" : "s"}`;
