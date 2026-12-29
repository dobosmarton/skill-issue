import { useQuery } from "@tanstack/react-query";
import type { ReactElement } from "react";
import { ItemActions, ItemContent, ItemDescription, ItemTitle } from "#components/ui/item";
import type { EarlierCheck } from "../../api.ts";
import { targetOf } from "../place.ts";
import type { CameFrom } from "../place.ts";
import { askEarlier } from "../questions.ts";
import { VERDICT_TITLES } from "../words.ts";
import { LinkRow, Rows } from "./rows.tsx";
import { SectionTitle } from "./section.tsx";
import { Sign } from "./sign.tsx";

const ASK_AGAIN_AFTER_MS = 10 * 60_000;

const START: CameFrom = { place: {} };

const EarlierCheckRow = ({ check }: Readonly<{ check: EarlierCheck }>): ReactElement => {
  const { name, repo, verdict } = check;
  return (
    <LinkRow place={targetOf(check)} cameFrom={START}>
      <Sign state={verdict} className="size-8" />
      <ItemContent>
        <ItemTitle className="text-base">{name}</ItemTitle>
        <ItemDescription className="line-clamp-1">{repo}</ItemDescription>
      </ItemContent>
      <ItemActions className="max-sm:basis-full max-sm:pl-12">
        {VERDICT_TITLES[verdict]}
      </ItemActions>
    </LinkRow>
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
    <section id="earlier" className="flex flex-col gap-6">
      <div className="flex max-w-xl flex-col gap-2">
        <SectionTitle>Checked earlier</SectionTitle>
        <p className="text-muted-foreground">
          Some of what visitors checked in the last week. This list changes once a day, and what you
          check can appear in it, too.
        </p>
      </div>
      <Rows>
        {checks.map((check) => (
          <EarlierCheckRow key={`${check.repo} ${check.folder}`} check={check} />
        ))}
      </Rows>
    </section>
  );
};
