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

/** The column of the clustering consensus added to a table (`withConsensus`). */
export const CONSENSUS = "clustering_consensus";

/** Statistics that fall as objects cluster (a Clark–Evans ratio below 1 is clustered); every other clustering statistic rises. */
const FALLS_WITH_CLUSTERING = new Set(["clark_evans_field", "clark_evans_r"]);

/**
 * A statistic's ρ turned so that a positive value means it agrees with clustering (as the consensus turns it): the same
 * ρ for a statistic that rises as objects cluster, its negative for one that falls (a Clark–Evans ratio); null stays null.
 */
export const alignedRho = (column: string, rho: number | null): number | null => (rho === null ? null : FALLS_WITH_CLUSTERING.has(column) ? -rho : rho);

/** Each statistic's mean and spread over `rows`, and which way it turns with clustering. */
function zScales(rows: readonly number[][], used: readonly string[]) {
  return used.map((c, k) => {
    const v = rows.map((row) => row[k]!);
    const mean = v.reduce((a, b) => a + b, 0) / v.length;
    const sd = Math.sqrt(v.reduce((a, b) => a + (b - mean) ** 2, 0) / Math.max(1, v.length - 1));
    return { mean, sd, sign: FALLS_WITH_CLUSTERING.has(c) ? -1 : 1 };
  });
}

/**
 * `table` with one more column, `CONSENSUS`: each sample's mean z-score over the clustering statistics in `columns` the
 * table has (each turned so that higher is more clustered), for the samples with every one of them (empty for others);
 * the table as it is, and none used, when it has fewer than two of them or fewer than three such samples.
 */
export function withConsensus(table: Table, columns: readonly string[]): { table: Table; used: string[] } {
  const used = columns.filter((c) => table.columns.includes(c));
  const idx = used.map((c) => table.columns.indexOf(c));
  const values = table.rows.map((r) => idx.map((i) => asFinite(r[i])));
  const complete = values.filter((v): v is number[] => v.every((x) => x !== null));
  if (used.length < 2 || complete.length < MIN_PAIRS) return { table, used: [] };
  const scales = zScales(complete, used);
  const score = (v: (number | null)[]) => (v.some((x) => x === null) ? null : scales.reduce((a, s, k) => a + (s.sd > 0 ? (s.sign * (v[k]! - s.mean)) / s.sd : 0), 0) / used.length);
  return { table: { ...table, columns: [...table.columns, CONSENSUS], rows: table.rows.map((r, i) => [...r, score(values[i]!)]) }, used };
}

export interface Separation {
  column: string;
  /** How often a sample of one condition lies above one of the other, the larger way round (0.5: no better than chance, 1: apart). */
  auc: number | null;
  n: number;
}

/** For a run of two conditions (`groups`, named in the `group` column): each of `columns`' area under the ROC curve at telling them apart; none for any other number of conditions. */
export function separations(table: Table, columns: readonly string[], group: string, groups: readonly string[]): Separation[] {
  const gi = table.columns.indexOf(group);
  if (gi < 0 || groups.length !== 2) return [];
  return columns.flatMap((column): Separation[] => {
    const ci = table.columns.indexOf(column);
    if (ci < 0) return [];
    const of = (g: string) => table.rows.flatMap((r) => (String(r[gi]) === g ? [asFinite(r[ci])] : [])).filter((x): x is number => x !== null);
    const [a, b] = [of(groups[0]!), of(groups[1]!)];
    if (!a.length || !b.length) return [{ column, auc: null, n: a.length + b.length }];
    const wins = a.reduce((w, x) => w + b.reduce((v, y) => v + (x > y ? 1 : x === y ? 0.5 : 0), 0), 0) / (a.length * b.length);
    return [{ column, auc: Math.max(wins, 1 - wins), n: a.length + b.length }];
  });
}
