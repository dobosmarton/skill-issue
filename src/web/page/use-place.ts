import { useCallback, useEffect, useState } from "react";
import { readPlace } from "./place.ts";
import type { Place } from "./place.ts";

type GoTo = (address: string) => void;

const isPlainClick = ({ button, metaKey, ctrlKey, shiftKey }: MouseEvent): boolean =>
  button === 0 && !(metaKey || ctrlKey || shiftKey);

/** The place that the address stands for, and a way to go to another one. */
export const usePlace = (): readonly [Place, GoTo] => {
  const [place, setPlace] = useState(() => readPlace(location.search));

  const goTo = useCallback((address: string): void => {
    history.pushState(null, "", address);
    window.scrollTo(0, 0);
    setPlace(readPlace(location.search));
  }, []);

  useEffect(() => {
    const goBack = (): void => setPlace(readPlace(location.search));
    /** Links within the page change the answer without loading the page again. */
    const followLink = (event: MouseEvent): void => {
      const link = event.target instanceof Element ? event.target.closest("a") : null;
      if (!link || !isPlainClick(event) || link.origin !== location.origin) return;
      event.preventDefault();
      goTo(link.href);
    };
    window.addEventListener("popstate", goBack);
    document.addEventListener("click", followLink);
    return (): void => {
      window.removeEventListener("popstate", goBack);
      document.removeEventListener("click", followLink);
    };
  }, [goTo]);

  return [place, goTo];
};
