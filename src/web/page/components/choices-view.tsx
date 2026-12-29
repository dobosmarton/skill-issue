import { Link } from "@tanstack/react-router";
import { ListIcon, SearchXIcon } from "lucide-react";
import type { ReactElement } from "react";
import { Empty, EmptyHeader, EmptyMedia, EmptyTitle } from "#components/ui/empty";
import type { FoundRepository } from "../../api.ts";
import { filterFolders, groupByFolder } from "../folders.ts";
import { linkToRepository } from "../place.ts";
import { countKinds } from "../words.ts";
import { ChoiceFilter, useFilter } from "./choice-filter.tsx";
import { ChoiceFolders } from "./choice-folders.tsx";
import { ChoiceList } from "./choice-list.tsx";
import { Panel } from "./panel.tsx";

/** From this many choices on, a filter is quicker than scrolling. */
const FILTER_FROM = 10;

const Offer = ({ found }: Readonly<{ found: FoundRepository }>): ReactElement => {
  const { repo, folder, choices } = found;
  const offer = `offers ${countKinds(choices)}. Pick the one you want to check.`;
  if (folder === "") return <p>{`${repo} ${offer}`}</p>;
  return (
    <p>
      The folder {folder} in{" "}
      <Link to="." search={{ link: linkToRepository(found) }}>
        {repo}
      </Link>{" "}
      {offer}
    </p>
  );
};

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

type ListProps = Readonly<{ found: FoundRepository; filter: string }>;

const Choices = ({ found, filter }: ListProps): ReactElement => {
  const folders = groupByFolder(found.choices, found.folder);
  const shown = filterFolders(folders, filter);
  if (shown.length === 0) return <NoMatch />;
  if (folders.length > 1) return <ChoiceFolders found={found} folders={shown} filter={filter} />;
  return <ChoiceList choices={shown.flatMap(({ choices }) => choices)} filter={filter} />;
};

type Props = Readonly<{ title: string; found: FoundRepository }>;

export const ChoicesView = ({ title, found }: Props): ReactElement => {
  const [filter, setFilter] = useFilter();
  return (
    <>
      <Panel icon={ListIcon} title={title}>
        <Offer found={found} />
      </Panel>
      {found.choices.length >= FILTER_FROM && <ChoiceFilter filter={filter} onChange={setFilter} />}
      <Choices found={found} filter={filter} />
    </>
  );
};
