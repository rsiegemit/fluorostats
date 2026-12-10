// How well the objects' spread (the Gini of their counts over tiles) agrees with the classical
// point-pattern statistics across samples: Spearman's ρ of each against it, the methods
// paper's comparison of spatial statistics. Pure functions over a run's per-sample table.

import type { Table } from "@/api/types";
import { asFinite } from "@/lib/format";

/** Ranks from 1, ties sharing their mean rank. */
function ranks(v: readonly number[]): number[] {
  const order = v.map((x, i) => [x, i] as const).sort((a, b) => a[0] - b[0]);
  const out = new Array<number>(v.length);
  for (let i = 0; i < order.length; ) {
    let j = i;
    while (j + 1 < order.length && order[j + 1]![0] === order[i]![0]) j++;
    for (let k = i; k <= j; k++) out[order[k]![1]] = (i + j) / 2 + 1;
    i = j + 1;
  }
  return out;
}

/** The smallest number of pairs a ρ is given for. */
const MIN_PAIRS = 3;

/** Spearman's ρ of paired values (ties averaged); null with fewer than three pairs or a constant side. */
export function spearman(x: readonly number[], y: readonly number[]): number | null {
  if (x.length < MIN_PAIRS) return null;
  const [rx, ry] = [ranks(x), ranks(y)];
  const mean = (r: number[]) => r.reduce((a, b) => a + b, 0) / r.length;
  const [mx, my] = [mean(rx), mean(ry)];
  let [sxy, sxx, syy] = [0, 0, 0];
  rx.forEach((a, i) => {
    const b = ry[i]!;
    sxy += (a - mx) * (b - my);
    sxx += (a - mx) ** 2;
    syy += (b - my) ** 2;
  });
  return sxx === 0 || syy === 0 ? null : sxy / Math.sqrt(sxx * syy);
}

export interface SpreadCorrelation {
  column: string;
  rho: number | null;
  /** Samples with a value of both. */
  n: number;
}

/** Each of `others` the table holds, with its ρ against `reference` over the samples that have both. */
export function spreadCorrelations(table: Table, reference: string, others: readonly string[]): SpreadCorrelation[] {
  const ri = table.columns.indexOf(reference);
  if (ri < 0) return [];
  return others.flatMap((column) => {
    const ci = table.columns.indexOf(column);
    if (ci < 0) return [];
    const pairs = table.rows.flatMap((r) => {
      const [a, b] = [asFinite(r[ri]), asFinite(r[ci])];
      return a !== null && b !== null ? [[a, b] as const] : [];
    });
    return [{ column, rho: spearman(pairs.map((p) => p[0]), pairs.map((p) => p[1])), n: pairs.length }];
  });
}
