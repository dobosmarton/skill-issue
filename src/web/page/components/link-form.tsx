import { Link } from "@tanstack/react-router";
import { useState } from "react";
import type { ReactElement, SubmitEvent } from "react";
import { Button } from "#components/ui/button";
import { Field, FieldDescription, FieldLabel } from "#components/ui/field";
import { Input } from "#components/ui/input";

type Props = Readonly<{
  initialLink: string;
  hasExamples: boolean;
  onCheck: (link: string) => void;
}>;

const ON_GITHUB =
  "https://github.com/vercel-labs/agent-skills/tree/main/skills/react-best-practices";
const WITH_MANY_SKILLS = "https://github.com/anthropics/skills";
const ON_SKILLS_SH = "https://skills.sh/anthropics/skills/pdf";
const INSTALL_COMMAND = "npx skills add supabase/agent-skills";

type ExampleProps = Readonly<{ link: string; children: string }>;

const ExampleLink = ({ link, children }: ExampleProps): ReactElement => (
  <Link to="." search={{ link }}>
    {children}
  </Link>
);

const Examples = (): ReactElement => (
  <FieldDescription>
    Examples: <ExampleLink link={ON_GITHUB}>a skill on GitHub</ExampleLink>,{" "}
    <ExampleLink link={WITH_MANY_SKILLS}>a repository to choose from</ExampleLink>,{" "}
    <ExampleLink link={ON_SKILLS_SH}>a page on skills.sh</ExampleLink>,{" "}
    <ExampleLink link={INSTALL_COMMAND}>an install command</ExampleLink>
  </FieldDescription>
);

export const LinkForm = ({ initialLink, hasExamples, onCheck }: Props): ReactElement => {
  const [link, setLink] = useState(initialLink);
  const submit = (event: SubmitEvent<HTMLFormElement>): void => {
    event.preventDefault();
    onCheck(link.trim());
  };
  return (
    <form id="form" onSubmit={submit}>
      <Field>
        <FieldLabel htmlFor="link">
          Link to a skill, a folder or a repository, or an install command
        </FieldLabel>
        <div className="flex flex-col sm:flex-row">
          <Input
            id="link"
            name="link"
            className="h-14 rounded-t-4xl rounded-b-none border-2 border-primary bg-card px-6 text-lg focus-visible:z-10 sm:rounded-l-4xl sm:rounded-r-none md:h-16 md:text-lg"
            required
            autoComplete="off"
            autoCapitalize="off"
            spellCheck={false}
            maxLength={2000}
            placeholder="github.com/owner/repository"
            value={link}
            onChange={(event) => setLink(event.target.value)}
          />
          <Button
            type="submit"
            className="h-14 rounded-t-none rounded-b-4xl px-8 text-lg focus-visible:z-10 sm:rounded-l-none sm:rounded-r-4xl md:h-16"
          >
            Check skill
          </Button>
        </div>
        {hasExamples && <Examples />}
      </Field>
    </form>
  );
};
