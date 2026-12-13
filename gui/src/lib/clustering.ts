// Which way a spatial statistic turns as objects cluster, so ρ against one reads alike for all.

/** Statistics that fall as objects cluster (a Clark–Evans ratio below 1 is clustered); every other clustering statistic rises. */
export const FALLS_WITH_CLUSTERING = new Set(["clark_evans_field", "clark_evans_r"]);

/**
 * A statistic's ρ turned so that a positive value means it agrees with clustering (as the consensus turns it): the same
 * ρ for a statistic that rises as objects cluster, its negative for one that falls (a Clark–Evans ratio); null stays null.
 */
export const alignedRho = (column: string, rho: number | null): number | null => (rho === null ? null : FALLS_WITH_CLUSTERING.has(column) ? -rho : rho);
