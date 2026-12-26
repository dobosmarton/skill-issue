import type { Found, Report, Target } from "../api.ts";

/** Something the user can read and act on. */
export class Problem extends Error {}

const NO_CONNECTION = "This website could not be reached. Check your connection and try again.";
const OUR_FAULT = "The check failed because of a problem on our side. Try again in a minute.";

const explain = async (response: Response): Promise<string> => {
  const body: { message?: string } = await response.json().catch(() => ({}));
  return body.message ?? OUR_FAULT;
};

const ask = async (path: string, signal: AbortSignal): Promise<Response> => {
  const response = await fetch(path, { signal }).catch((error: unknown) => {
    if (signal.aborted) throw error;
    throw new Problem(NO_CONNECTION, { cause: error });
  });
  if (!response.ok) throw new Problem(await explain(response));
  return response;
};

export const askFind = async (link: string, signal: AbortSignal): Promise<Found> =>
  (await ask(`api/find?${new URLSearchParams({ link })}`, signal)).json();

export const askCheck = async (
  { repo, commit, folder, kind }: Target,
  signal: AbortSignal
): Promise<Report> => {
  const query = new URLSearchParams({ repo, commit, folder, kind });
  return (await ask(`api/check?${query}`, signal)).json();
};
