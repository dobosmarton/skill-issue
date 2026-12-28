import { Link } from "@tanstack/react-router";
import { ChevronRightIcon, ListIcon, SearchIcon, SearchXIcon } from "lucide-react";
import { useState } from "react";
import type { ReactElement } from "react";
import { Badge } from "#components/ui/badge";
import { Empty, EmptyHeader, EmptyMedia, EmptyTitle } from "#components/ui/empty";
import { Field, FieldLabel } from "#components/ui/field";
import { InputGroup, InputGroupAddon, InputGroupInput } from "#components/ui/input-group";
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemTitle,
} from "#components/ui/item";
import type { Choice } from "../../api.ts";
import { targetOf } from "../place.ts";
import { count, countKinds } from "../words.ts";
import { Panel } from "./panel.tsx";

/** From this many choices on, a filter is quicker than scrolling. */
const FILTER_FROM = 10;

const matches = ({ name, description }: Choice, wanted: string): boolean =>
  `${name} ${description ?? ""}`.toLowerCase().includes(wanted.trim().toLowerCase());

const ChoiceItem = ({ choice }: Readonly<{ choice: Choice }>): ReactElement => (
  <Item variant="outline" size="sm" render={<Link to="." search={targetOf(choice)} />}>
    <ItemContent>
      <ItemTitle className="line-clamp-none flex-wrap">
        {choice.name}
        {choice.kind === "plugin" && (
          <Badge variant="secondary">Plugin with {count(choice.skillCount, "skill")}</Badge>
        )}
      </ItemTitle>
      <ItemDescription>{choice.description ?? "No description"}</ItemDescription>
    </ItemContent>
    <ItemActions>
      <ChevronRightIcon className="size-4 text-muted-foreground" />
    </ItemActions>
  </Item>
);

const ChoiceList = ({ choices }: Readonly<{ choices: readonly Choice[] }>): ReactElement => (
  <ItemGroup>
    {choices.map((choice) => (
      <div role="listitem" key={`${choice.kind} ${choice.folder}`}>
        <ChoiceItem choice={choice} />
      </div>
    ))}
  </ItemGroup>
);

type FilterProps = Readonly<{ wanted: string; onChange: (wanted: string) => void }>;

const Filter = ({ wanted, onChange }: FilterProps): ReactElement => (
  <Field>
    <FieldLabel htmlFor="filter">Filter by name or description</FieldLabel>
    <InputGroup>
      <InputGroupAddon>
        <SearchIcon />
      </InputGroupAddon>
      <InputGroupInput
        id="filter"
        type="search"
        autoComplete="off"
        value={wanted}
        onChange={(event) => onChange(event.target.value)}
      />
    </InputGroup>
  </Field>
);

const NoMatch = (): ReactElement => (
  <Empty>
    <EmptyHeader>
      <EmptyMedia variant="icon">
        <SearchXIcon />
      </EmptyMedia>
      <EmptyTitle>Nothing matches this filter</EmptyTitle>
    </EmptyHeader>
  </Empty>
);

type Props = Readonly<{ title: string; repo: string; choices: readonly Choice[] }>;

export const ChoicesView = ({ title, repo, choices }: Props): ReactElement => {
  const [wanted, setWanted] = useState("");
  const shown = choices.filter((choice) => matches(choice, wanted));
  return (
    <>
      <Panel icon={ListIcon} title={title}>
        <p>
          {repo} offers {countKinds(choices)}.
        </p>
      </Panel>
      {choices.length >= FILTER_FROM && <Filter wanted={wanted} onChange={setWanted} />}
      {shown.length > 0 ? <ChoiceList choices={shown} /> : <NoMatch />}
    </>
  );
};
