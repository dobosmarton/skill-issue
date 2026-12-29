import type { ReactElement, ReactNode } from "react";
import { cn } from "#lib/utils";
import { Sign } from "./sign.tsx";
import type { SignState } from "./sign.tsx";

type Props = Readonly<{
  sign?: SignState;
  title: string;
  /** Only a verdict gives a panel a colour. */
  className?: string;
  children: ReactNode;
}>;

/** The answer to what was asked: always in the same place, under the field. */
export const Panel = ({ sign, title, className, children }: Props): ReactElement => (
  <section
    aria-labelledby="answer-title"
    className={cn("flex flex-col gap-4 md:flex-row md:gap-6", className)}
  >
    {sign && <Sign state={sign} className="-m-1 size-16 md:-mt-2 md:size-20" />}
    <div className="flex max-w-3xl flex-col gap-4">
      {/* The page announces the title itself, and then moves the focus to it. */}
      <h1
        id="answer-title"
        tabIndex={-1}
        className="font-heading text-4xl leading-none font-bold tracking-tight text-balance outline-none md:text-6xl"
      >
        {title}
      </h1>
      {children}
    </div>
  </section>
);
