import type { ComponentProps, ComponentType, ReactElement, ReactNode } from "react";
import { Alert, AlertDescription, AlertTitle } from "#components/ui/alert";

type Props = Readonly<{
  /** Only a verdict gives a panel a colour. */
  variant?: ComponentProps<typeof Alert>["variant"];
  icon: ComponentType<{ className?: string }>;
  title: string;
  children: ReactNode;
}>;

/** The answer to what was asked: always in the same place, under the field. */
export const Panel = ({
  variant = "default",
  icon: Icon,
  title,
  children,
}: Props): ReactElement => (
  // Not an alert: the page announces the title itself, and then moves the focus to it.
  <Alert variant={variant} role="region" aria-labelledby="answer-title" className="gap-3 p-5">
    <Icon className="size-8" />
    <AlertTitle className="text-2xl font-semibold tracking-tight">
      <h1 id="answer-title" tabIndex={-1} className="outline-none">
        {title}
      </h1>
    </AlertTitle>
    <AlertDescription className="flex max-w-2xl flex-col gap-3 [&_p:not(:last-child)]:mb-0">
      {children}
    </AlertDescription>
  </Alert>
);
