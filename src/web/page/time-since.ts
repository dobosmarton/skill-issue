const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

const UNITS = [
  { unit: "day", length: 24 * HOUR },
  { unit: "hour", length: HOUR },
  { unit: "minute", length: MINUTE },
] as const;

const FORMAT = new Intl.RelativeTimeFormat("en-GB");

/** For example "2 hours ago". A visitor's clock can be wrong, so the future is just now. */
export const timeSince = (moment: number, now = Date.now()): string => {
  const elapsed = now - moment;
  const largest = UNITS.find(({ length }) => elapsed >= length);
  if (!largest) return "just now";
  return FORMAT.format(-Math.floor(elapsed / largest.length), largest.unit);
};
