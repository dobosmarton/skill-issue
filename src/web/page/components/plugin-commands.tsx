import { CheckIcon, CopyIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { ReactElement } from "react";
import { Button } from "#components/ui/button";
import { CardFooter } from "#components/ui/card";
import { Section } from "./section.tsx";

const LABELS = { ready: "Copy commands", copied: "Copied", selected: "Selected, now copy them" };
type CopyState = keyof typeof LABELS;

const SHOW_RESULT_FOR_MS = 2_000;

/** Browsers can refuse to copy. The text is then selected, ready to be copied by hand. */
const copyText = async (element: HTMLElement): Promise<CopyState> => {
  try {
    await navigator.clipboard.writeText(element.textContent);
    return "copied";
  } catch {
    getSelection()?.selectAllChildren(element);
    return "selected";
  }
};

const useCopyState = (): readonly [CopyState, (state: CopyState) => void] => {
  const [state, setState] = useState<CopyState>("ready");
  useEffect(() => {
    if (state === "ready") return;
    const timer = setTimeout(() => setState("ready"), SHOW_RESULT_FOR_MS);
    return (): void => clearTimeout(timer);
  }, [state]);
  return [state, setState];
};

export const PluginCommands = (): ReactElement => {
  const commands = useRef<HTMLElement>(null);
  const [state, setState] = useCopyState();
  const copy = async (): Promise<void> => {
    if (commands.current) setState(await copyText(commands.current));
  };
  const Icon = state === "copied" ? CheckIcon : CopyIcon;
  const footer = (
    <CardFooter>
      <Button id="copy" variant="outline" onClick={copy}>
        <Icon data-icon="inline-start" />
        {LABELS[state]}
      </Button>
    </CardFooter>
  );
  return (
    <Section title="Check every skill automatically" footer={footer}>
      <p>
        The Claude Code plugin makes the same check before a skill is installed and before it runs.
        Run these two commands in a terminal.
      </p>
      <pre className="rounded-lg bg-muted p-3 font-mono text-xs leading-relaxed whitespace-pre-wrap">
        <code ref={commands}>
          claude plugin marketplace add dobosmarton/skill-issue{" "}
          <span className="whitespace-nowrap">--sparse</span> .claude-plugin plugin{"\n"}
          claude plugin install skill-issue@skill-issue
        </code>
      </pre>
    </Section>
  );
};
