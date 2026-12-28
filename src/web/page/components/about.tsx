import type { ReactElement } from "react";
import { PluginCommands } from "./plugin-commands.tsx";
import { BulletList, Section } from "./section.tsx";

const MAJESTIC = "https://majestic.com/reports/majestic-million";
const TRANCO = "https://tranco-list.eu";

const LIMITS = [
  "It is no proof that a skill is safe. The review can miss things.",
  "A person can publish a good skill for a company’s product. The answer then says that it is not from that company.",
  "Only public repositories on GitHub can be checked.",
];

const ASKED = [
  "An AI model reads the skill’s text and compares it with its description.",
  "GitHub and skills.sh tell who published it.",
  "To find out whether an account is a company’s own, we ask the MCP Registry and look at the company’s website. They never see the skill’s text.",
];

export const About = (): ReactElement => (
  <div className="grid gap-4 md:grid-cols-2">
    <Section title="What a check cannot tell you">
      <BulletList items={LIMITS} />
    </Section>
    <Section title="Who is asked">
      <BulletList items={ASKED} />
      <p>
        Which websites are well known comes from <a href={MAJESTIC}>The Majestic Million</a> (CC BY
        3.0) and <a href={TRANCO}>Tranco</a>.
      </p>
    </Section>
    <div className="md:col-span-2">
      <PluginCommands />
    </div>
  </div>
);
