import type { Found, Report, Target } from "../api.ts";
import { TOO_MANY_CHECKS } from "../too-many-checks.ts";

/** Something the user can read and act on. */
class Problem extends Error {}

const NO_CONNECTION = "This website could not be reached. Check your connection and try again.";
const OUR_FAULT = "The check failed because of a problem on our side. Try again in a minute.";
/** The firewall answers with this as well, but without an explanation that a visitor could read. */
const TOO_MANY_STATUS = 429;

const readProblem = async (response: Response): Promise<Problem> => {
  const body: { message?: string } = await response.json().catch(() => ({}));
  const isTooMany = response.status === TOO_MANY_STATUS;
  return new Problem(body.message ?? (isTooMany ? TOO_MANY_CHECKS : OUR_FAULT));
};

const ask = async (path: string, signal: AbortSignal): Promise<Response> => {
  const response = await fetch(path, { signal }).catch((cause: unknown) => {
    throw new Problem(NO_CONNECTION, { cause });
  });
  if (!response.ok) throw await readProblem(response);
  return response;
};

// The answers are not checked here: the server writes them with the schemas in api.ts, and those
// would make this page twice as large.

export const askFind = async (link: string, signal: AbortSignal): Promise<Found> =>
  (await ask(`api/find?${new URLSearchParams({ link })}`, signal)).json();

export const askCheck = async (target: Target, signal: AbortSignal): Promise<Report> =>
  (await ask(`api/check?${new URLSearchParams(target)}`, signal)).json();

/** What to tell the user when a question failed. */
export const explain = (error: Error): string =>
  error instanceof Problem ? error.message : OUR_FAULT;
