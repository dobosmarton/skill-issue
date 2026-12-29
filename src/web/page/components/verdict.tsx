import { InfoIcon } from "lucide-react";
import type { ReactElement, ReactNode } from "react";
import { cn } from "#lib/utils";
import type { Assessment, Mark, Verdict } from "../../../core/assessment.ts";
import { needsHeadline, wordsFor } from "../words.ts";
import { Panel } from "./panel.tsx";
import { BulletList } from "./section.tsx";

export const VERDICT_FILLS: Readonly<Record<Verdict, string>> = {
  verified: "bg-verified-muted",
  unknown: "bg-unknown-muted",
  blocked: "bg-blocked-muted",
};

/** Without a colour of its own, because it can stand under every verdict and does not change it. */
const PublisherLine = ({ mark }: Readonly<{ mark: Mark }>): ReactElement => (
  <p id="mark" role="note" className="flex gap-2 text-lg font-medium">
    <InfoIcon className="mt-1 size-5 shrink-0" />
    {mark.text}
  </p>
);

type Props = Readonly<{
  assessment: Assessment;
  reasons: readonly string[];
  /** What was checked. */
  children?: ReactNode;
}>;

export const VerdictPanel = ({ assessment, reasons, children }: Props): ReactElement => {
  const { title, advice } = wordsFor(assessment);
  const { verdict, headline, mark, admission } = assessment;
  return (
    <Panel
      sign={verdict}
      title={title}
      className={cn("rounded-4xl p-6 md:p-8", VERDICT_FILLS[verdict])}
    >
      {mark && <PublisherLine mark={mark} />}
      {children}
      {needsHeadline(assessment) && <p className="font-semibold">{headline}</p>}
      {reasons.length > 1 ? (
        <BulletList items={reasons} />
      ) : (
        reasons.map((reason) => <p key={reason}>{reason}</p>)
      )}
      {admission && <p>{admission}</p>}
      <p>{advice}</p>
    </Panel>
  );
};
