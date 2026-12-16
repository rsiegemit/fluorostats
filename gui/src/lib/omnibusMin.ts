// The engine's limits on its rank tests, which the catalog serves on every analysis (`test_limits`): the fewest groups
// a test across all of them (Kruskal–Wallis) is run on (two are the pairwise test itself), how many values a rank
// test's p is exact for, and the fewest values in every group Kruskal–Wallis's χ² approximation takes beyond that.
// Every view reads them here; the catalog's values replace the shipped ones as soon as the catalog is read
// (`api/client.ts`), as `trendMin` does.

import type { Analysis } from "@/api/types";

type Limits = NonNullable<Analysis["test_limits"]>;

/** The engine's limits as shipped, used until the catalog is read; held equal to `stats_omnibus.MIN_GROUPS`,
    `stats.EXACT_MAX_N`, `stats_omnibus.MIN_CHI2_SIZE` and `stats.SD_BELOW_N` by tests/test_literals.py. */
const SHIPPED: Limits = { omnibus_min_groups: 3, exact_max_n: 50, chi2_min_size: 5, sd_below_n: 10 };

let served: Limits = SHIPPED;

/** Take the limits the catalog serves (every analysis serves the engine's). */
export function takeTestLimits(analyses: readonly Pick<Analysis, "test_limits">[]): void {
  served = analyses.find((a) => a.test_limits)?.test_limits ?? served;
}

/** The fewest groups a test across all of them (Kruskal–Wallis) is run on. */
export const omnibusMinGroups = (): number => served.omnibus_min_groups;
/** The most values a rank test's p is exact for (Mann–Whitney per comparison; Kruskal–Wallis in all). */
export const exactMaxN = (): number => served.exact_max_n;
/** The fewest values in every group for Kruskal–Wallis's χ² approximation, beyond `exactMaxN` values. */
export const chi2MinSize = (): number => served.chi2_min_size;
/** Below this many values in every condition a condition mean is drawn ± SD, not ± SEM (`stats.spread_is_sd`): the
    board's charts and the run's figures follow the one rule. */
export const sdBelowN = (): number => served.sd_below_n;
