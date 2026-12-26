const MAX_LISTED = 5;

/** "a, b and 3 more", so one long list cannot bury the rest of a message. */
export const listSome = (values: readonly string[]): string => {
  const shown = values.slice(0, MAX_LISTED).join(", ");
  const hidden = values.length - MAX_LISTED;
  return hidden > 0 ? `${shown} and ${hidden} more` : shown;
};
