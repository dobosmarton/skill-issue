import { Schema } from "effect";

/** Reads as "the skill <kind>". */
export const DangerKind = Schema.Literals([
  "runs a download",
  "runs encoded text",
  "deletes files",
  "loses git work",
  "needs administrator rights",
  "skips permission checks",
  "runs at startup or on a schedule",
  "opens a server to the network",
  "touches stored keys",
  "sends private files",
  "follows text from the internet",
  "weakens security settings",
  "hides text",
  "contains a compiled program",
]);
export type DangerKind = typeof DangerKind.Type;
