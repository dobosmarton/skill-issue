import { Link, useMatch, useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";
import type { ReactElement } from "react";
import { buttonVariants } from "#components/ui/button";
import { cn } from "#lib/utils";
import { About } from "./components/about.tsx";
import { AnswerView } from "./components/answer-view.tsx";
import { EarlierChecks } from "./components/earlier-checks.tsx";
import { LinkForm } from "./components/link-form.tsx";
import { Sign } from "./components/sign.tsx";
import { Introduction, PossibleAnswers } from "./components/start.tsx";
import { linkFor } from "./place.ts";
import { useAnswer } from "./use-answer.ts";
import type { Answer } from "./use-answer.ts";
import { titleOf } from "./words.ts";

const NAME = "skill-issue";

const Header = (): ReactElement => (
  <header className="flex items-center justify-between py-5">
    <Link
      to="."
      search={{}}
      activeOptions={{ exact: true }}
      className="flex items-center gap-2 font-heading text-xl font-bold tracking-tight"
    >
      <Sign state="logo" className="-mx-1 size-8" />
      {NAME}
    </Link>
    <a
      href="https://github.com/dobosmarton/skill-issue"
      className={cn(buttonVariants({ variant: "link" }), "px-0")}
    >
      Source code
    </a>
  </header>
);

const useDocumentTitle = (answer: Answer | null): void => {
  const title = answer
    ? `${titleOf(answer)} | ${NAME}`
    : `${NAME}: check a skill before you install it`;
  useEffect(() => {
    document.title = title;
  }, [title]);
};

/** For screen readers. It has to be on the page before its text changes. */
const Status = ({ answer }: Readonly<{ answer: Answer | null }>): ReactElement => (
  <p id="status" role="status" className="sr-only">
    {answer?.kind === "waiting" ? answer.activity : answer && titleOf(answer)}
  </p>
);

export const App = (): ReactElement => {
  // Both from the same match: read apart, a new time could stand next to the old place for a moment.
  const { search: place, context } = useMatch({ from: "/$" });
  const navigate = useNavigate();
  const answer = useAnswer(place, context.askedAt);
  useDocumentTitle(answer);
  const link = linkFor(place);
  const isStart = link === "";
  // Asking again starts afresh, also about the same link. An old filter would be out of place there.
  const question = `${context.askedAt} ${link}`;
  return (
    <div className="mx-auto flex max-w-5xl flex-col px-5 pb-16">
      <Header />
      <main className="flex flex-col gap-10 pt-4 md:gap-16 md:pt-10">
        {isStart && <Introduction />}
        <LinkForm
          key={link}
          initialLink={link}
          hasExamples={isStart}
          onCheck={(wanted) =>
            navigate({ to: ".", search: { link: wanted }, state: { askedAt: Date.now() } })
          }
        />
        <Status answer={answer} />
        {isStart && <PossibleAnswers />}
        {isStart && <EarlierChecks />}
        {answer && <AnswerView key={question} answer={answer} />}
        <About />
      </main>
    </div>
  );
};
