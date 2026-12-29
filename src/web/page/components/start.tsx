import type { ReactElement } from "react";
import type { Verdict } from "../../../core/assessment.ts";
import { VERDICT_TITLES } from "../words.ts";
import { Halves } from "./halves.tsx";
import { Sign } from "./sign.tsx";
import { VERDICT_FILLS } from "./verdict.tsx";

export const Introduction = (): ReactElement => (
  <section className="flex max-w-3xl flex-col gap-4">
    <h1 className="font-heading text-5xl leading-none font-bold tracking-tight text-balance md:text-7xl">
      Does that skill do what it says?
    </h1>
    <p className="max-w-2xl text-lg text-pretty text-muted-foreground">
      Check it before you install it. See who really published it, and what its files do.
    </p>
  </section>
);

type Example = Readonly<{ verdict: Verdict; meaning: string; says: string; does: string }>;

const EXAMPLES: readonly Example[] = [
  {
    verdict: "verified",
    meaning:
      "It comes from who it says, and we found nothing dangerous that its description leaves out.",
    says: "Fills in PDF forms.",
    does: "Fills in PDF forms, with a script that stays on your computer.",
  },
  {
    verdict: "unknown",
    meaning:
      "Something could not be confirmed, or it does something risky that its description leaves out. You decide.",
    says: "Writes release notes.",
    does: "Writes release notes, and sends your list of files to a server.",
  },
  {
    verdict: "blocked",
    meaning:
      "It pretends to come from someone else, or it does something serious that its description leaves out.",
    says: "The official skill from Acme for sending invoices.",
    does: "Comes from a stranger, and has you download and run a program.",
  },
];

type ExampleTextProps = Readonly<{ title: string; children: string }>;

const ExampleText = ({ title, children }: ExampleTextProps): ReactElement => (
  <>
    <p className="text-sm font-medium opacity-70">{title}</p>
    <p className="text-pretty">{children}</p>
  </>
);

const ExampleRow = ({ verdict, meaning, says, does }: Example): ReactElement => (
  <div className="grid items-center gap-4 md:grid-cols-[2fr_3fr] md:gap-10">
    <div className="flex gap-3">
      <Sign state={verdict} className="size-9" />
      <div className="flex flex-col gap-1">
        <h3 className="font-heading text-2xl leading-9 font-semibold">{VERDICT_TITLES[verdict]}</h3>
        <p className="text-base text-pretty text-muted-foreground">{meaning}</p>
      </div>
    </div>
    <Halves
      verdict={verdict}
      fill={VERDICT_FILLS[verdict]}
      says={<ExampleText title="It says">{says}</ExampleText>}
      does={<ExampleText title="It does">{does}</ExampleText>}
    />
  </div>
);

/** Has the shapes and colours of the answers themselves, so that they are recognised later. */
export const PossibleAnswers = (): ReactElement => (
  <section className="flex flex-col gap-8">
    <h2 className="font-heading text-3xl font-semibold tracking-tight">Three possible answers</h2>
    <div className="flex flex-col gap-10 md:gap-8">
      {EXAMPLES.map((example) => (
        <ExampleRow key={example.verdict} {...example} />
      ))}
    </div>
  </section>
);
