import { BadgeCheckIcon, CircleQuestionMarkIcon, OctagonXIcon } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import type { ReactElement, ReactNode } from "react";
import type { Assessment, Verdict } from "../../../core/assessment.ts";
import { needsHeadline, wordsFor } from "../words.ts";
import { Panel } from "./panel.tsx";
import { BulletList } from "./section.tsx";

export const VERDICT_ICONS: Readonly<Record<Verdict, LucideIcon>> = {
  verified: BadgeCheckIcon,
  unknown: CircleQuestionMarkIcon,
  blocked: OctagonXIcon,
};

type Props = Readonly<{
  assessment: Assessment;
  reasons: readonly string[];
  /** What was checked. */
  children?: ReactNode;
}>;

export const VerdictPanel = ({ assessment, reasons, children }: Props): ReactElement => {
  const { title, advice } = wordsFor(assessment);
  return (
    <Panel variant={assessment.verdict} icon={VERDICT_ICONS[assessment.verdict]} title={title}>
      {children}
      {needsHeadline(assessment) && <p className="font-semibold">{assessment.headline}</p>}
      {reasons.length > 1 ? (
        <BulletList items={reasons} />
      ) : (
        reasons.map((reason) => <p key={reason}>{reason}</p>)
      )}
      <p>{advice}</p>
    </Panel>
  );
};
