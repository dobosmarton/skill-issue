import type { ReactElement, ReactNode } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "#components/ui/card";

export const SectionTitle = ({ children }: Readonly<{ children: string }>): ReactElement => (
  <h2 className="font-heading text-2xl font-semibold tracking-tight">{children}</h2>
);

type Props = Readonly<{ title: string; children: ReactNode }>;

/** A white sheet with a title. */
export const Section = ({ title, children }: Props): ReactElement => (
  <Card className="gap-4 rounded-4xl text-base ring-0 [--card-spacing:--spacing(6)]">
    <CardHeader>
      <CardTitle>
        <SectionTitle>{title}</SectionTitle>
      </CardTitle>
    </CardHeader>
    <CardContent className="flex flex-col gap-3">{children}</CardContent>
  </Card>
);

export const BulletList = ({ items }: Readonly<{ items: readonly string[] }>): ReactElement => (
  <ul className="flex list-disc flex-col gap-1.5 pl-5 marker:text-muted-foreground">
    {items.map((item) => (
      <li key={item}>{item}</li>
    ))}
  </ul>
);
