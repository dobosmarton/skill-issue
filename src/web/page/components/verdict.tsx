import { BadgeCheckIcon, CircleQuestionMarkIcon, InfoIcon, OctagonXIcon } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import type { ReactElement, ReactNode } from "react";
import { Item, ItemContent, ItemMedia, ItemTitle } from "#components/ui/item";
import type { Assessment, Mark, Verdict } from "../../../core/assessment.ts";
import { needsHeadline, wordsFor } from "../words.ts";
import { Panel } from "./panel.tsx";
import { BulletList } from "./section.tsx";

export const VERDICT_ICONS: Readonly<Record<Verdict, LucideIcon>> = {
  verified: BadgeCheckIcon,
  unknown: CircleQuestionMarkIcon,
  blocked: OctagonXIcon,
};

/** Without a colour, because it can stand under every verdict and does not change it. */
const MarkLine = ({ mark }: Readonly<{ mark: Mark }>): ReactElement => (
  <Item id="mark" role="note" variant="outline" size="sm" className="bg-background">
    <ItemMedia variant="icon">
      <InfoIcon />
    </ItemMedia>
    <ItemContent>
      <ItemTitle className="line-clamp-none">{mark.text}</ItemTitle>
    </ItemContent>
  </Item>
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
    <Panel variant={verdict} icon={VERDICT_ICONS[verdict]} title={title}>
      {mark && <MarkLine mark={mark} />}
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
