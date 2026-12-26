import type { ReactElement, ReactNode } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "#components/ui/card";

type Props = Readonly<{ title: string; footer?: ReactNode; children: ReactNode }>;

export const Section = ({ title, footer, children }: Props): ReactElement => (
  <Card>
    <CardHeader>
      <CardTitle>
        <h2>{title}</h2>
      </CardTitle>
    </CardHeader>
    <CardContent className="flex flex-1 flex-col gap-3">{children}</CardContent>
    {footer}
  </Card>
);

export const BulletList = ({ items }: Readonly<{ items: readonly string[] }>): ReactElement => (
  <ul className="flex list-disc flex-col gap-1.5 pl-5">
    {items.map((item) => (
      <li key={item}>{item}</li>
    ))}
  </ul>
);
