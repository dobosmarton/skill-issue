import { useState } from "react";
import type { ReactElement, SubmitEvent } from "react";
import { Button } from "#components/ui/button";
import { Field, FieldDescription, FieldLabel } from "#components/ui/field";
import { Input } from "#components/ui/input";
import { addressOfLink } from "../place.ts";

type Props = Readonly<{
  initialLink: string;
  hasExamples: boolean;
  onCheck: (link: string) => void;
}>;

const ON_GITHUB =
  "https://github.com/vercel-labs/agent-skills/tree/main/skills/react-best-practices";
const ON_SKILLS_SH = "https://skills.sh/anthropics/skills/pdf";
const INSTALL_COMMAND = "npx skills add supabase/agent-skills";

const Examples = (): ReactElement => (
  <FieldDescription>
    Examples: <a href={addressOfLink(ON_GITHUB)}>a skill on GitHub</a>,{" "}
    <a href={addressOfLink(ON_SKILLS_SH)}>a page on skills.sh</a>,{" "}
    <a href={addressOfLink(INSTALL_COMMAND)}>an install command</a>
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
        <FieldLabel htmlFor="link">Link to a skill, or its install command</FieldLabel>
        <div className="flex flex-col gap-2 sm:flex-row">
          <Input
            id="link"
            name="link"
            className="h-10"
            required
            autoComplete="off"
            autoCapitalize="off"
            spellCheck={false}
            maxLength={2000}
            placeholder="github.com/owner/repository"
            value={link}
            onChange={(event) => setLink(event.target.value)}
          />
          <Button type="submit" className="h-10 px-4">
            Check skill
          </Button>
        </div>
        {hasExamples && <Examples />}
      </Field>
    </form>
  );
};
