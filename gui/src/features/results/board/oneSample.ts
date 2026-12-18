// A run whose every condition has one sample (a set of phantoms, one stack per design):
// nothing can be tested, so the board leads with the values side by side, one row per
// sample, rather than with a card per measure that each says "Not tested".

import type { MetricSpec, StripGroup } from "../summaryModel";

/** Whether every condition with a sample has exactly one, and there are two or more such conditions. */
export function oneSampleEach(groups: readonly StripGroup[]): boolean {
  const sampled = groups.filter((g) => g.nPrimary > 0);
  return sampled.length >= 2 && sampled.every((g) => g.nPrimary === 1);
}

/** Whether every condition with a sample has exactly one, one condition alone included: its values are the result, as a table,
    never a full-width chart of one dot per measure (design r3 R3-5). */
export function oneSampleRun(groups: readonly StripGroup[]): boolean {
  const sampled = groups.filter((g) => g.nPrimary > 0);
  return sampled.length >= 1 && sampled.every((g) => g.nPrimary === 1);
}

interface OneSampleRow {
  condition: string;
  /** The sample's label as the run wrote it ("" when the measure has none). */
  sample: string;
  /** Each measure's value, in the order given; null where the sample has none. */
  values: (number | null)[];
}

/** One row per condition (in the first measure's order): its sample and each measure's value. */
export function oneSampleRows(metrics: readonly MetricSpec[], groupsOf: (column: string) => StripGroup[]): OneSampleRow[] {
  const by = metrics.map((m) => groupsOf(m.column));
  const names = [...new Set(by.flatMap((gs) => gs.filter((g) => g.nPrimary > 0).map((g) => g.name)))];
  return names.map((condition) => {
    const own = by.map((gs) => gs.find((g) => g.name === condition)?.points.find((p) => !p.aux) ?? null);
    return { condition, sample: own.find((p) => p !== null)?.label ?? "", values: own.map((p) => p?.value ?? null) };
  });
}
