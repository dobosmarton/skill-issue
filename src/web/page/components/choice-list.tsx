import { useMatch } from "@tanstack/react-router";
import { ChevronRightIcon } from "lucide-react";
import type { ReactElement } from "react";
import { Badge } from "#components/ui/badge";
import { ItemActions, ItemContent, ItemDescription, ItemTitle } from "#components/ui/item";
import type { Choice } from "../../api.ts";
import { targetOf, withFilter } from "../place.ts";
import type { CameFrom } from "../place.ts";
import { describePlugin, summarise } from "../words.ts";
import { LinkRow, Rows } from "./rows.tsx";

type RowProps = Readonly<{ choice: Choice; cameFrom: CameFrom }>;

const ChoiceRow = ({ choice, cameFrom }: RowProps): ReactElement => (
  <LinkRow place={targetOf(choice)} cameFrom={cameFrom}>
    <ItemContent>
      <ItemTitle className="line-clamp-none text-base">
        {choice.name}{" "}
        {choice.kind === "plugin" && <Badge variant="secondary">{describePlugin(choice)}</Badge>}
      </ItemTitle>
      <ItemDescription>{summarise(choice.description)}</ItemDescription>
    </ItemContent>
    <ItemActions>
      <ChevronRightIcon className="size-4 text-muted-foreground" />
    </ItemActions>
  </LinkRow>
);

type Props = Readonly<{ choices: readonly Choice[]; filter: string }>;

export const ChoiceList = ({ choices, filter }: Props): ReactElement => {
  const { search: place, context } = useMatch({ from: "/$" });
  // The address gets a new filter a moment later than the list.
  const cameFrom = { place: withFilter(place, filter), askedAt: context.askedAt };
  return (
    <Rows>
      {choices.map((choice) => (
        <ChoiceRow key={`${choice.kind} ${choice.folder}`} choice={choice} cameFrom={cameFrom} />
      ))}
    </Rows>
  );
};
