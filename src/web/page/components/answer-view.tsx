import { useEffect, useRef } from "react";
import type { ReactElement } from "react";
import type { Assessment } from "../../../core/assessment.ts";
import { sortDetails } from "../findings.ts";
import type { Answer } from "../use-answer.ts";
import { titleOf } from "../words.ts";
import { ChoicesView } from "./choices-view.tsx";
import { Panel } from "./panel.tsx";
import { Details, ReportView } from "./report-view.tsx";
import { VerdictPanel } from "./verdict.tsx";

type Props = Readonly<{ answer: Answer }>;

/** For a website that carries a company's name. There is no skill to show. */
const WebsiteView = ({ assessment }: Readonly<{ assessment: Assessment }>): ReactElement => {
  const { reasons, others } = sortDetails(assessment.details);
  return (
    <>
      <VerdictPanel assessment={assessment} reasons={reasons} />
      <Details findings={others} />
    </>
  );
};

const Content = ({ answer }: Props): ReactElement => {
  const title = titleOf(answer);
  switch (answer.kind) {
    case "waiting":
      return (
        <Panel sign="waiting" title={title}>
          <p>{answer.activity}</p>
          <p>{answer.note}</p>
        </Panel>
      );
    case "report":
      return <ReportView report={answer.report} />;
    case "website":
      return <WebsiteView assessment={answer.assessment} />;
    case "choices":
      return <ChoicesView title={title} found={answer.found} />;
    case "problem":
      return (
        <Panel title={title}>
          <p>{answer.message}</p>
        </Panel>
      );
  }
};

/** Moves the focus to every final answer, so that a keyboard or screen reader goes on from there. */
export const AnswerView = ({ answer }: Props): ReactElement => {
  const view = useRef<HTMLDivElement>(null);
  const isFinal = answer.kind !== "waiting";
  useEffect(() => {
    if (isFinal) view.current?.querySelector("h1")?.focus({ preventScroll: true });
  }, [isFinal]);
  return (
    <div id="answer" ref={view} className="flex flex-col gap-8">
      <Content answer={answer} />
    </div>
  );
};
