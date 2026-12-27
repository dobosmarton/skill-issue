import { randomUUID } from "node:crypto";

/** The marker is random, so that a text cannot fake the end of its own section. */
export type Marked = Readonly<{ marker: string; wrap: (lines: readonly string[]) => string }>;

/** Marks where text that somebody else wrote begins and ends. */
export const markUntrusted = (): Marked => {
  const marker = randomUUID();
  return {
    marker,
    wrap: (lines) => [`BEGIN ${marker}`, ...lines, `END ${marker}`].join("\n"),
  };
};

const MAX_SENTENCE = 300;

export const squash = (text: string): string => text.replace(/\s+/g, " ").trim();

const cut = (text: string, length: number): string =>
  text.length > length ? `${text.slice(0, length)}…` : text;

/** Results are shown to an agent, so text that came out of a skill must not run on. */
export const toSentence = (text: string, length = MAX_SENTENCE): string =>
  cut(squash(text), length);
