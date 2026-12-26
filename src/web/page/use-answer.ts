import { useEffect, useState } from "react";
import { findAnswer } from "./find-answer.ts";
import type { Answer } from "./find-answer.ts";
import type { Place } from "./place.ts";

type Latest = Readonly<{ place: Place; answer: Answer }>;

/** The answer for a place, or null when there is none yet. Leaving a place stops its question. */
export const useAnswer = (place: Place): Answer | null => {
  const [latest, setLatest] = useState<Latest | null>(null);

  useEffect(() => {
    const question = new AbortController();
    const show = (answer: Answer): void => {
      if (!question.signal.aborted) setLatest({ place, answer });
    };
    void findAnswer(place, show, question.signal);
    return (): void => question.abort();
  }, [place]);

  // An answer for the previous place must never be shown as the answer for this one.
  return latest?.place === place ? latest.answer : null;
};
