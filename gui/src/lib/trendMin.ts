// The fewest ordered conditions with values a trend is tested across (two are a comparison, not a trend): the
// engine's `stats_trend.MIN_GROUPS`, which the catalog serves as each analysis's `trend_min_groups`. Every view
// reads it here; the catalog's value replaces the shipped one as soon as the catalog is read (`api/hooks.ts`).

import type { Analysis } from "@/api/types";

/** The engine's minimum as shipped, used until the catalog is read; held equal to `stats_trend.MIN_GROUPS` by tests/test_literals.py. */
const SHIPPED_TREND_MIN = 3;

let served = SHIPPED_TREND_MIN;

/** Take the minimum the catalog serves (every analysis serves the engine's one). */
export function takeTrendMin(analyses: readonly Pick<Analysis, "trend_min_groups">[]): void {
  served = analyses.find((a) => a.trend_min_groups)?.trend_min_groups ?? served;
}

/** The fewest ordered conditions a trend is tested across, as the catalog serves it. */
export const trendMinGroups = (): number => served;
