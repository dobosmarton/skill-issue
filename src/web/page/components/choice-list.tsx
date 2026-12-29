import { Link, useMatch } from "@tanstack/react-router";
import { ChevronRightIcon } from "lucide-react";
import type { ReactElement } from "react";
import { Badge } from "#components/ui/badge";
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemTitle,
} from "#components/ui/item";
import type { Choice } from "../../api.ts";
import { targetOf, withFilter } from "../place.ts";
import type { CameFrom } from "../place.ts";
import { describePlugin, summarise } from "../words.ts";

type ItemProps = Readonly<{ choice: Choice; cameFrom: CameFrom }>;

const ChoiceItem = ({ choice, cameFrom }: ItemProps): ReactElement => (
  <Item
    variant="outline"
    size="sm"
    render={<Link to="." search={targetOf(choice)} state={{ cameFrom }} />}
  >
    <ItemContent>
      <ItemTitle className="line-clamp-none flex-wrap">
        {choice.name}
        {choice.kind === "plugin" && <Badge variant="secondary">{describePlugin(choice)}</Badge>}
      </ItemTitle>
      <ItemDescription>{summarise(choice.description)}</ItemDescription>
    </ItemContent>
    <ItemActions>
      <ChevronRightIcon className="size-4 text-muted-foreground" />
    </ItemActions>
  </Item>
);

type Props = Readonly<{ choices: readonly Choice[]; filter: string }>;

export const ChoiceList = ({ choices, filter }: Props): ReactElement => {
  const { search: place, context } = useMatch({ from: "/$" });
  // The address gets a new filter a moment later than the list.
  const cameFrom = { place: withFilter(place, filter), askedAt: context.askedAt };
  return (
    <ItemGroup>
      {choices.map((choice) => (
        <div role="listitem" key={`${choice.kind} ${choice.folder}`}>
          <ChoiceItem choice={choice} cameFrom={cameFrom} />
        </div>
      ))}
    </ItemGroup>
  );
};
