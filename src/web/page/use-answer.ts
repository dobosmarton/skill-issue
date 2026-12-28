import { skipToken, useQuery } from "@tanstack/react-query";
import type { Assessment } from "../../core/assessment.ts";
import type { Choice, Found, Report, Target } from "../api.ts";
import { targetOf } from "./place.ts";
import type { Place } from "./place.ts";
import { askCheck, askFind, explain } from "./questions.ts";

/** What the page has to say about a place. */
export type Answer =
  | Readonly<{ kind: "waiting"; title: string; activity: string; note: string }>
  | Readonly<{ kind: "report"; report: Report }>
  | Readonly<{ kind: "website"; assessment: Assessment }>
  | Readonly<{ kind: "choices"; repo: string; choices: readonly Choice[] }>
  | Readonly<{ kind: "problem"; message: string }>;

const LOOKING: Answer = {
  kind: "waiting",
  title: "Looking for the skill",
  activity: "Downloading the repository’s list of files from GitHub.",
  note: "Large repositories take longer.",
};

const checking = (name: string): Answer => ({
  kind: "waiting",
  title: `Checking ${name}`,
  activity: "Comparing its files with what companies published, then reading what it does.",
  note: "The first check of a version can take a minute.",
});

type Chosen = Readonly<{ name: string; target: Target }>;

const onlyChoice = (found: Found): Chosen | null => {
  const [first, ...others] = found._tag === "Repository" ? found.choices : [];
  return first && others.length === 0 ? { name: first.name, target: targetOf(first) } : null;
};

/** What to check: the version in the address, or the only one that the link leads to. */
const choose = (place: Place, found: Found | undefined): Chosen | null => {
  if (!("commit" in place)) return found ? onlyChoice(found) : null;
  return { name: place.folder.split("/").at(-1) || place.repo, target: place };
};

/**
 * The answer for a place, or null when there is nothing to ask. Leaving a place stops its question.
 * What was asked at another time is another question, even when it is about the same place.
 */
export const useAnswer = (place: Place, askedAt: number | undefined): Answer | null => {
  const link = "commit" in place ? undefined : place.link;
  const { data: found, error: findError } = useQuery({
    queryKey: ["find", link, askedAt],
    queryFn: link ? ({ signal }): Promise<Found> => askFind(link, signal) : skipToken,
  });
  const chosen = choose(place, found);
  const { data: report, error: checkError } = useQuery({
    queryKey: ["check", chosen?.target, askedAt],
    queryFn: chosen ? ({ signal }): Promise<Report> => askCheck(chosen.target, signal) : skipToken,
  });

  const error = findError ?? checkError;
  if (error) return { kind: "problem", message: explain(error) };
  if (report) return { kind: "report", report };
  if (chosen) return checking(chosen.name);
  if (found?._tag === "Website") return { kind: "website", assessment: found.assessment };
  if (found) return { kind: "choices", repo: found.repo, choices: found.choices };
  return link ? LOOKING : null;
};
