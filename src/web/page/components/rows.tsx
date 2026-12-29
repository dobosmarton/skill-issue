import { Link } from "@tanstack/react-router";
import type { ReactElement, ReactNode } from "react";
import { Item, ItemGroup } from "#components/ui/item";
import type { CameFrom, Place } from "../place.ts";

/** One sheet with a line between the rows. */
export const Rows = ({ children }: Readonly<{ children: ReactNode }>): ReactElement => (
  <ItemGroup className="gap-0 divide-y overflow-hidden rounded-4xl bg-card">{children}</ItemGroup>
);

type RowProps = Readonly<{ place: Place; cameFrom: CameFrom; children: ReactNode }>;

/** The whole row is the link. */
export const LinkRow = ({ place, cameFrom, children }: RowProps): ReactElement => (
  <div role="listitem">
    <Item
      className="gap-x-4 gap-y-1 rounded-none px-5 py-3.5 text-base focus-visible:ring-inset md:px-6"
      render={<Link to="." search={place} state={{ cameFrom }} />}
    >
      {children}
    </Item>
  </div>
);
