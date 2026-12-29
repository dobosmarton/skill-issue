import type { ReactElement, ReactNode } from "react";
import { cn } from "#lib/utils";
import type { Verdict } from "../../../core/assessment.ts";

const GAPS: Readonly<Record<Verdict, string>> = {
  verified: "gap-px",
  unknown: "gap-4 md:gap-8",
  blocked: "gap-px md:py-4",
};

const HALF = "flex flex-1 flex-col gap-1 p-5 md:p-6";
const CORNERS = {
  says: "rounded-t-4xl md:rounded-l-4xl md:rounded-tr-none",
  does: "rounded-b-4xl md:rounded-r-4xl md:rounded-bl-none",
};

/** On a phone the halves stand on top of each other, so there they slip apart sideways. */
const SLIPPED = {
  says: "mr-8 in-[#answer]:motion-safe:animate-settle md:mr-0 md:-translate-y-4",
  does: "ml-8 in-[#answer]:motion-safe:animate-settle md:ml-0 md:translate-y-4",
};

type Props = Readonly<{
  verdict: Verdict;
  /** The class for the background of both halves. */
  fill: string;
  says: ReactNode;
  does: ReactNode;
}>;

/**
 * What a skill says next to what it does. They form a whole when they match, have a gap between
 * them when something is open, and have slipped apart when they do not match.
 */
export const Halves = ({ verdict, fill, says, does }: Props): ReactElement => {
  const hasSlipped = verdict === "blocked";
  return (
    <div className={cn("flex flex-col md:flex-row", GAPS[verdict])}>
      <div className={cn(HALF, CORNERS.says, hasSlipped && SLIPPED.says, fill)}>{says}</div>
      <div className={cn(HALF, CORNERS.does, hasSlipped && SLIPPED.does, fill)}>{does}</div>
    </div>
  );
};
