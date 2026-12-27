import type { ReactElement } from "react";
import { Alert, AlertDescription, AlertTitle } from "#components/ui/alert";
import type { Verdict } from "../../../core/assessment.ts";
import { VERDICT_ICONS } from "./verdict.tsx";

export const Introduction = (): ReactElement => (
  <section className="flex flex-col gap-2">
    <h1 className="text-3xl font-semibold tracking-tight text-balance">
      Check a skill before you install it
    </h1>
    <p className="text-muted-foreground">
      See who really published it, and whether it does more than it says.
    </p>
  </section>
);

const MEANINGS: readonly Readonly<{ verdict: Verdict; title: string; meaning: string }>[] = [
  {
    verdict: "verified",
    title: "Does what it says",
    meaning:
      "It comes from who it says, and we found nothing dangerous that its description leaves out.",
  },
  {
    verdict: "unknown",
    title: "Take a closer look",
    meaning:
      "Something could not be confirmed, or it does something risky that its description leaves out. You decide.",
  },
  {
    verdict: "blocked",
    title: "Don’t install this",
    meaning:
      "It pretends to come from someone else, or it does something serious that its description leaves out.",
  },
];

/** Looks like the answers themselves, so that they are recognised later. */
export const PossibleAnswers = (): ReactElement => (
  <section className="flex flex-col gap-3">
    <h2 className="font-medium">The three possible answers</h2>
    <div className="grid gap-4 md:grid-cols-3">
      {MEANINGS.map(({ verdict, title, meaning }) => {
        const Icon = VERDICT_ICONS[verdict];
        return (
          <Alert key={verdict} variant={verdict} role="group" className="content-start p-4">
            <Icon />
            <AlertTitle>
              <h3>{title}</h3>
            </AlertTitle>
            <AlertDescription>{meaning}</AlertDescription>
          </Alert>
        );
      })}
    </div>
  </section>
);
