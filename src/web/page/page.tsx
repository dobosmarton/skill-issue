import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createRootRoute, createRoute, createRouter, RouterProvider } from "@tanstack/react-router";
import { useState } from "react";
import type { ReactElement } from "react";
import { App } from "./app.tsx";
import { parseQuery, readPlace, toQuery } from "./place.ts";
import type { CameFrom } from "./place.ts";

const rootRoute = createRootRoute();

/** There is only one page, in whatever folder it is served from. */
const pageRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "$",
  validateSearch: readPlace,
  beforeLoad: ({ location: { state } }) => ({ askedAt: state.askedAt, cameFrom: state.cameFrom }),
  component: App,
});

// oxlint-disable-next-line typescript/explicit-function-return-type -- the router's types follow from its routes
const createPageRouter = () =>
  createRouter({
    routeTree: rootRoute.addChildren([pageRoute]),
    parseSearch: parseQuery,
    stringifySearch: toQuery,
    search: { strict: true },
    scrollRestoration: true,
  });

/* oxlint-disable typescript/consistent-type-definitions -- only an interface can be added to */
declare module "@tanstack/react-router" {
  interface Register {
    router: ReturnType<typeof createPageRouter>;
  }
  interface HistoryState {
    /** When the user pressed the button. Links lead to answers that may be known already. */
    askedAt?: number | undefined;
    cameFrom?: CameFrom;
  }
}
/* oxlint-enable typescript/consistent-type-definitions */

const createQueryClient = (): QueryClient =>
  new QueryClient({
    defaultOptions: {
      queries: {
        // An answer never changes while somebody reads it.
        staleTime: Infinity,
        // Asking again counts for the visitor's limit, so that is up to them.
        retry: false,
        // Without a connection, the page says so. By default it would wait for one.
        networkMode: "always",
      },
    },
  });

export const Page = (): ReactElement => {
  const [queryClient] = useState(createQueryClient);
  const [router] = useState(createPageRouter);
  return (
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  );
};
