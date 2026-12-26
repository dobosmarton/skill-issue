import type { Assessment } from "../../core/assessment.ts";
import type { Choice, Report, Target } from "../api.ts";
import type { Place } from "./place.ts";
import { askCheck, askFind, Problem } from "./questions.ts";

/** What the page has to say about a place. */
export type Answer =
  | Readonly<{ kind: "waiting"; title: string; activity: string; note: string }>
  | Readonly<{ kind: "report"; report: Report }>
  | Readonly<{ kind: "website"; assessment: Assessment }>
  | Readonly<{ kind: "choices"; repo: string; choices: readonly Choice[] }>
  | Readonly<{ kind: "problem"; message: string }>;

/** Is called for every step on the way, and for the final answer. */
export type Show = (answer: Answer) => void;

const checkTarget = async (
  target: Target,
  name: string,
  show: Show,
  signal: AbortSignal
): Promise<void> => {
  show({
    kind: "waiting",
    title: `Checking ${name}`,
    activity: "Comparing its files with what companies published, then reading what it does.",
    note: "The first check of a version can take a minute.",
  });
  show({ kind: "report", report: await askCheck(target, signal) });
};

const checkLink = async (link: string, show: Show, signal: AbortSignal): Promise<void> => {
  show({
    kind: "waiting",
    title: "Looking for the skill",
    activity: "Downloading the repository’s list of files from GitHub.",
    note: "Large repositories take longer.",
  });
  const found = await askFind(link, signal);
  if (found._tag === "Website") return show({ kind: "website", assessment: found.assessment });
  const [first, ...others]: readonly Choice[] = found.choices;
  if (first && others.length === 0) return checkTarget(first, first.name, show, signal);
  show({ kind: "choices", repo: found.repo, choices: found.choices });
};

const answerTo = async (place: Place, show: Show, signal: AbortSignal): Promise<void> => {
  if (place.view === "start") return;
  if (place.view === "link") return checkLink(place.link, show, signal);
  const { target } = place;
  const name = target.folder.split("/").at(-1) || target.repo;
  return checkTarget(target, name, show, signal);
};

export const findAnswer = async (place: Place, show: Show, signal: AbortSignal): Promise<void> => {
  try {
    await answerTo(place, show, signal);
  } catch (error) {
    if (signal.aborted) return;
    if (!(error instanceof Problem)) throw error;
    show({ kind: "problem", message: error.message });
  }
};
