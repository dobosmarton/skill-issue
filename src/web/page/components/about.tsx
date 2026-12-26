import type { ReactElement } from "react";
import { PluginCommands } from "./plugin-commands.tsx";
import { BulletList, Section } from "./section.tsx";

const LIMITS = [
  "It is no proof that a skill is safe. The review can miss things.",
  "Only public repositories on GitHub can be checked.",
  "To review a skill, its text is sent to Claude.",
];

export const About = (): ReactElement => (
  <div className="grid gap-4 md:grid-cols-2">
    <Section title="What a check cannot tell you">
      <BulletList items={LIMITS} />
    </Section>
    <PluginCommands />
  </div>
);
