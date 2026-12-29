import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import type { ReactElement } from "react";
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemMedia,
  ItemTitle,
} from "#components/ui/item";
import type { Verdict } from "../../../core/assessment.ts";
import type { EarlierCheck } from "../../api.ts";
import { targetOf } from "../place.ts";
import type { CameFrom } from "../place.ts";
import { askEarlier } from "../questions.ts";
import { VERDICT_TITLES } from "../words.ts";
import { VERDICT_ICONS } from "./verdict.tsx";

const ASK_AGAIN_AFTER_MS = 10 * 60_000;

const VERDICT_COLOURS: Readonly<Record<Verdict, string>> = {
  verified: "text-verified",
  unknown: "text-unknown",
  blocked: "text-blocked",
};

const START: CameFrom = { place: {} };

const EarlierCheckItem = ({ check }: Readonly<{ check: EarlierCheck }>): ReactElement => {
  const { name, repo, verdict } = check;
  const Icon = VERDICT_ICONS[verdict];
  return (
    <Item
      variant="outline"
      size="sm"
      render={<Link to="." search={targetOf(check)} state={{ cameFrom: START }} />}
    >
      <ItemMedia variant="icon" className={VERDICT_COLOURS[verdict]}>
        <Icon />
      </ItemMedia>
      <ItemContent>
        <ItemTitle>{name}</ItemTitle>
        <ItemDescription className="line-clamp-1">{repo}</ItemDescription>
      </ItemContent>
      <ItemActions>{VERDICT_TITLES[verdict]}</ItemActions>
    </Item>
  );
};

/** Stays away until there is something to show. The page is just as useful without it. */
export const EarlierChecks = (): ReactElement | null => {
  const { data: checks = [] } = useQuery({
    queryKey: ["earlier"],
    queryFn: ({ signal }) => askEarlier(signal),
    staleTime: ASK_AGAIN_AFTER_MS,
  });
  if (checks.length === 0) return null;
  return (
    <section id="earlier" className="flex flex-col gap-3">
      <div>
        <h2 className="font-medium">Checked earlier</h2>
        <p className="text-sm text-muted-foreground">
          Some of what visitors checked in the last week. This list changes once a day, and what you
          check can appear in it, too.
        </p>
      </div>
      <ItemGroup>
        {checks.map((check) => (
          <div role="listitem" key={`${check.repo} ${check.folder}`}>
            <EarlierCheckItem check={check} />
          </div>
        ))}
      </ItemGroup>
    </section>
  );
};
