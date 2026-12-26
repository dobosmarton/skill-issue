import { useEffect } from "react";
import type { ReactElement } from "react";
import { buttonVariants } from "#components/ui/button";
import { cn } from "#lib/utils";
import { About } from "./components/about.tsx";
import { AnswerView } from "./components/answer-view.tsx";
import { LinkForm } from "./components/link-form.tsx";
import { Introduction, PossibleAnswers } from "./components/start.tsx";
import type { Answer } from "./find-answer.ts";
import { addressOfLink, linkFor } from "./place.ts";
import { useAnswer } from "./use-answer.ts";
import { usePlace } from "./use-place.ts";
import { titleOf } from "./words.ts";

const NAME = "skill-issue";

const Header = (): ReactElement => (
  <header className="flex items-center justify-between py-3">
    <a href="./" className="font-semibold">
      {NAME}
    </a>
    <a
      href="https://github.com/dobosmarton/skill-issue"
      className={cn(buttonVariants({ variant: "link" }), "px-0")}
    >
      Source code
    </a>
  </header>
);

const useDocumentTitle = (answer: Answer | null): void => {
  useEffect(() => {
    document.title = answer
      ? `${titleOf(answer)} | ${NAME}`
      : `${NAME}: check a skill before you install it`;
  }, [answer]);
};

/** For screen readers. It has to be on the page before its text changes. */
const Status = ({ answer }: Readonly<{ answer: Answer | null }>): ReactElement => (
  <p id="status" role="status" className="sr-only">
    {answer?.kind === "waiting" ? answer.activity : answer && titleOf(answer)}
  </p>
);

export const App = (): ReactElement => {
  const [place, goTo] = usePlace();
  const answer = useAnswer(place);
  useDocumentTitle(answer);
  const isStart = place.view === "start";
  const link = linkFor(place);
  return (
    <div className="mx-auto flex max-w-4xl flex-col px-4 pb-12">
      <Header />
      <main className="flex flex-col gap-8 pt-4">
        {isStart && <Introduction />}
        <LinkForm
          key={link}
          initialLink={link}
          hasExamples={isStart}
          onCheck={(wanted) => goTo(addressOfLink(wanted))}
        />
        <Status answer={answer} />
        {isStart && <PossibleAnswers />}
        {answer && <AnswerView answer={answer} />}
        <About />
      </main>
    </div>
  );
};
