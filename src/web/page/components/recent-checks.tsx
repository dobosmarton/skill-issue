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
import type { RecentCheck } from "../../api.ts";
import { targetOf } from "../place.ts";
import type { CameFrom } from "../place.ts";
import { askRecent } from "../questions.ts";
import { timeSince } from "../time-since.ts";
import { VERDICT_TITLES } from "../words.ts";
import { VERDICT_ICONS } from "./verdict.tsx";

const ASK_AGAIN_AFTER_MS = 60_000;

const VERDICT_COLOURS: Readonly<Record<Verdict, string>> = {
  verified: "text-verified",
  unknown: "text-unknown",
  blocked: "text-blocked",
};

const START: CameFrom = { place: {} };

const RecentItem = ({ check }: Readonly<{ check: RecentCheck }>): ReactElement => {
  const { name, repo, verdict, checkedAt } = check;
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
      <ItemActions className="flex-col items-end gap-1 text-sm">
        <span>{VERDICT_TITLES[verdict]}</span>
        <span className="text-muted-foreground">{timeSince(checkedAt)}</span>
      </ItemActions>
    </Item>
  );
};

/** Stays away until there is something to show. The page is just as useful without it. */
export const RecentChecks = (): ReactElement | null => {
  const { data: checks = [] } = useQuery({
    queryKey: ["recent"],
    queryFn: ({ signal }) => askRecent(signal),
    staleTime: ASK_AGAIN_AFTER_MS,
  });
  if (checks.length === 0) return null;
  return (
    <section id="recent" className="flex flex-col gap-3">
      <div>
        <h2 className="font-medium">Recently checked</h2>
        <p className="text-sm text-muted-foreground">
          What visitors checked in the last 7 days. What you check can appear here, too.
        </p>
      </div>
      <ItemGroup>
        {checks.map((check) => (
          <div role="listitem" key={`${check.repo} ${check.folder}`}>
            <RecentItem check={check} />
          </div>
        ))}
      </ItemGroup>
    </section>
  );
};
