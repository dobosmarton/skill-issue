import type { EarlierCheck, Found, Report, Target } from "../api.ts";
import { TOO_MANY_CHECKS } from "../too-many-checks.ts";

/** Something the user can read and act on. */
class Problem extends Error {}

const NO_CONNECTION = "This website could not be reached. Check your connection and try again.";
const OUR_FAULT = "The check failed because of a problem on our side. Try again in a minute.";
const MAYBE_A_BOT =
  "This website could not tell that you are not a bot. Reload the page and try again.";
const REFUSED_STATUS = 403;
/** The firewall answers with this as well, but without an explanation that a visitor could read. */
const TOO_MANY_STATUS = 429;

/** When the page is loaded again, the firewall lets a real browser prove itself. */
const isTakenForBot = ({ status, headers }: Response): boolean =>
  status === REFUSED_STATUS || headers.get("x-vercel-mitigated") === "challenge";

const readProblem = async (response: Response): Promise<Problem> => {
  if (isTakenForBot(response)) return new Problem(MAYBE_A_BOT);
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

export const askEarlier = async (signal: AbortSignal): Promise<readonly EarlierCheck[]> =>
  (await ask("api/earlier", signal)).json();

/** What to tell the user when a question failed. */
export const explain = (error: Error): string =>
  error instanceof Problem ? error.message : OUR_FAULT;
