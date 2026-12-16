// How many charts a run that writes tables only has drawn (its figures are its charts): each ChartFrame drawn on its
// Summary or Figures tab says its title once, and the Figures tab counts them.

import { createContext, useCallback, useContext, useEffect, useState } from "react";

/** Says a chart's title once it is drawn; a no-op outside a counted run. */
export const ChartTally = createContext<(title: string) => void>(() => {});

/** Count the charts drawn: each title once, kept while the run shows (a tab switched away keeps its count); reset for another run (`key`). */
export function useChartTally(key: string): { count: number | null; say: (title: string) => void } {
  const [seen, setSeen] = useState<{ key: string; titles: ReadonlySet<string> }>({ key, titles: new Set() });
  const titles = seen.key === key ? seen.titles : new Set<string>();
  const say = useCallback(
    (title: string) =>
      setSeen((prev) => {
        const known = prev.key === key ? prev.titles : new Set<string>();
        return known.has(title) ? (prev.key === key ? prev : { key, titles: known }) : { key, titles: new Set([...known, title]) };
      }),
    [key],
  );
  return { count: titles.size ? titles.size : null, say };
}

/** Say this chart's title to the run's tally once drawn. */
export function useTallied(title: string): void {
  const say = useContext(ChartTally);
  useEffect(() => say(title), [say, title]);
}
