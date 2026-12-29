import type { ReactElement } from "react";
import { cn } from "#lib/utils";
import type { Verdict } from "../../../core/assessment.ts";

export type SignState = Verdict | "waiting" | "logo";

/** Classes for each half. A pixel is one unit of the drawing, so they fit every size. */
type HalfClasses = Readonly<{ says: string; does: string }>;

/** Only an answer moves: once, from a whole to where the halves belong. */
const SETTLE = "in-[#answer]:motion-safe:animate-settle";

const WHOLE: HalfClasses = { says: "", does: "" };
const APART: HalfClasses = {
  says: cn("-translate-x-[2.5px]", SETTLE),
  does: cn("translate-x-[2.5px]", SETTLE),
};
const SLIPPED: HalfClasses = {
  says: cn("-translate-y-[4px]", SETTLE),
  does: cn("translate-y-[4px]", SETTLE),
};
const TRYING_TO_LINE_UP: HalfClasses = {
  says: "motion-safe:animate-line-up",
  does: "motion-safe:animate-line-up motion-safe:[animation-direction:alternate-reverse]",
};

const LOOKS: Readonly<Record<SignState, Readonly<{ colour: string; halves: HalfClasses }>>> = {
  verified: { colour: "text-verified", halves: WHOLE },
  unknown: { colour: "text-unknown", halves: APART },
  blocked: { colour: "text-blocked", halves: SLIPPED },
  waiting: { colour: "text-primary motion-reduce:animate-pulse", halves: TRYING_TO_LINE_UP },
  logo: { colour: "text-primary", halves: SLIPPED },
};

type Props = Readonly<{ state: SignState; className?: string }>;

/** What a skill says and what it does, as two half discs. The words next to it say the same. */
export const Sign = ({ state, className }: Props): ReactElement => {
  const { colour, halves } = LOOKS[state];
  return (
    <svg
      viewBox="0 0 32 32"
      fill="currentColor"
      aria-hidden
      className={cn("size-6 shrink-0", colour, className)}
    >
      <path className={cn("opacity-55", halves.says)} d="M16 4a12 12 0 0 0 0 24z" />
      <path className={halves.does} d="M16 4a12 12 0 0 1 0 24z" />
    </svg>
  );
};
