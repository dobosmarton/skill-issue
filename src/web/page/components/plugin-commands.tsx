import { CheckIcon, CopyIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { ReactElement } from "react";
import { Button } from "#components/ui/button";
import { SectionTitle } from "./section.tsx";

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
  return (
    <section className="grid gap-6 rounded-4xl bg-primary p-6 text-primary-foreground md:col-span-2 md:grid-cols-[2fr_3fr] md:gap-10 md:p-8">
      <div className="flex flex-col items-start gap-3">
        <SectionTitle>Check every skill automatically</SectionTitle>
        <p>
          The Claude Code plugin makes the same check before a skill is installed and before it
          runs. Run these two commands in a terminal.
        </p>
        <Button id="copy" variant="secondary" onClick={copy}>
          <Icon data-icon="inline-start" />
          {LABELS[state]}
        </Button>
      </div>
      <pre className="self-center font-mono text-sm leading-relaxed whitespace-pre-wrap">
        <code ref={commands}>
          claude plugin marketplace add dobosmarton/skill-issue{" "}
          <span className="whitespace-nowrap">--sparse</span> .claude-plugin plugin{"\n"}
          claude plugin install skill-issue@skill-issue
        </code>
      </pre>
    </section>
  );
};
