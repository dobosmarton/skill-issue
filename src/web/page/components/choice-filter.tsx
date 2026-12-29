import { useMatch, useNavigate } from "@tanstack/react-router";
import { SearchIcon } from "lucide-react";
import { useState } from "react";
import type { ReactElement } from "react";
import { Field, FieldLabel } from "#components/ui/field";
import { InputGroup, InputGroupAddon, InputGroupInput } from "#components/ui/input-group";
import { filterOf, withFilter } from "../place.ts";

/** The filter stands in the address too, so that it is still there after a look at one skill. */
export const useFilter = (): readonly [string, (filter: string) => void] => {
  const { search: place } = useMatch({ from: "/$" });
  const navigate = useNavigate();
  const [filter, setFilter] = useState(filterOf(place));
  const change = (next: string): void => {
    setFilter(next);
    void navigate({
      to: ".",
      search: withFilter(place, next),
      state: true,
      replace: true,
      resetScroll: false,
    });
  };
  return [filter, change];
};

type Props = Readonly<{ filter: string; onChange: (filter: string) => void }>;

export const ChoiceFilter = ({ filter, onChange }: Props): ReactElement => (
  <Field>
    <FieldLabel htmlFor="filter">Filter by name or description</FieldLabel>
    <InputGroup className="h-11 rounded-xl bg-card">
      <InputGroupAddon className="pl-4">
        <SearchIcon />
      </InputGroupAddon>
      <InputGroupInput
        id="filter"
        type="search"
        autoComplete="off"
        value={filter}
        onChange={(event) => onChange(event.target.value)}
      />
    </InputGroup>
  </Field>
);
