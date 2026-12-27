import { hasProperty, isError, isString } from "effect/Predicate";

/** The code that Node gives an error, such as "ENOTFOUND". Empty when there is none. */
export const codeOf = (error: unknown): string =>
  hasProperty(error, "code") && isString(error.code) ? error.code : "";

/** Keeps the message of what a promise was rejected with. */
export const toError = (thrown: unknown): Error =>
  isError(thrown) ? thrown : new Error(String(thrown));
