// The Kruskal–Wallis omnibus test beside the pairwise tests: with three or more conditions, whether any differs
// at all, one test per measure (the server's `stats_omnibus`, on the very samples the board draws).

import { useQuery } from "@tanstack/react-query";
import { api } from "@/api/client";
import type { Omnibus, Scalar, Table } from "@/api/types";
import { asFinite, P_SCI_BELOW, sciText, sig3 } from "@/lib/format";
import type { StripGroup } from "../summaryModel";
import { censoredWho, primaryValues, qText, statCeil } from "./words";

/** The fewest conditions an omnibus test is for: two are the pairwise test itself. */
export const OMNIBUS_MIN = 3;

/** A measure's conditions as the test reads them: each one's primary samples, the conditions with none left out. */
export const omnibusGroups = (groups: readonly StripGroup[]): number[][] => groups.map(primaryValues).filter((v) => v.length > 0);

const HOW: Record<string, string> = { exact: "exact permutation p", permutation: "permutation p, seeded", "chi-squared approximation": "χ² approximation" };

const NOT_TESTED = "Kruskal–Wallis not tested";

/** "A, B and C". */
const listText = (items: readonly string[]) => (items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`);

/**
 * Why a measure of three or more conditions is not tested across them, or null when it can be: values beyond the
 * depths sampled (right-censored) have no rank to give, and groups of one sample are no test of the conditions.
 */
export function omnibusRefusal(groups: readonly StripGroup[]): string | null {
  const censored = groups.filter((g) => (g.censoredAbove ?? 0) > 0);
  const sized = omnibusGroups(groups);
  if (sized.length + censored.filter((g) => g.n === 0).length < OMNIBUS_MIN) return null;
  if (censored.length) return `${NOT_TESTED}: the values of ${listText(censoredWho(censored, "samples"))} lie beyond the depths sampled (censored), so they cannot be ranked.`;
  if (sized.every((v) => v.length === 1)) return `${NOT_TESTED}: every condition has one sample.`;
  if (sized.filter((v) => v.length >= 2).length < 2) return `${NOT_TESTED}: fewer than two conditions have two samples.`;
  return null;
}

/**
 * "Kruskal–Wallis across 7 conditions · p = 0.0013 · q = 0.0041": one line, as the caption gives a pair's test (its H and
 * how p was found in `omnibusHow`). Why it was not tested when it was not; null with fewer than three conditions.
 */
export function omnibusText(o: Omnibus | undefined, groups: readonly StripGroup[] = []): string | null {
  const refused = omnibusRefusal(groups);
  if (refused) return refused;
  if (!o || o.n_groups < OMNIBUS_MIN) return null;
  const across = `Kruskal–Wallis across ${o.n_groups} conditions`;
  if (o.p === null || o.h === null) return `${across}: not tested${o.reason ? ` (${o.reason})` : ""}.`;
  // no random arrangement reached H: p is at most 1 / (arrangements + 1), its q at most its value too
  // a bound is rounded up, never down, so it stays true
  // p and q in one style on one line: both scientific when either is (r15 quant walk S12)
  const sci = [o.p, o.q].some((v) => v !== null && v > 0 && v < P_SCI_BELOW);
  const as = (v: number | null, name: string) => (sci && v !== null && v > 0 ? `${name} = ${sciText(v, 1)}` : qText(v, name));
  const [p, q] = o.p_bound ? [`p ≤ ${statCeil(o.p)}`, `q ≤ ${statCeil(o.q)}`] : [as(o.p, "p"), as(o.q, "q")];
  return [across, p, q].join(" · ");
}

/** The test behind the line, for its tooltip: H, its degrees of freedom, how p was found and the correction. */
export function omnibusHow(o: Omnibus): string {
  const how = HOW[o.p_method] ?? o.p_method;
  const bound = o.p_bound && o.p ? ` (no one of ${(Math.round(1 / o.p) - 1).toLocaleString("en-US")} random arrangements reached H)` : "";
  return `Kruskal–Wallis H = ${o.h === null ? "—" : sig3(o.h)} (df ${o.df}), ${how}${bound}; q corrected across the measures (Benjamini–Hochberg).`;
}

/** How p was found, from the `test` the run wrote (`stats_omnibus.TESTS`): "" when the measure was not tested. */
const methodOf = (test: string) => (/chi-squared/i.test(test) ? "chi-squared approximation" : /exact/i.test(test) ? "exact" : /permutation/i.test(test) ? "permutation" : "");

/**
 * The omnibus tests a run wrote (its omnibus.csv: one row per measure, `stats_omnibus.omnibus_table`), by measure:
 * what the board says of them is the file's own numbers, never a second computation.
 */
export function omnibusFromTable(table: Pick<Table, "columns" | "rows">): Map<string, Omnibus> {
  const c = (name: string) => table.columns.indexOf(name);
  if (c("metric") < 0) return new Map();
  const num = (r: Scalar[], name: string) => (c(name) < 0 ? null : asFinite(r[c(name)]));
  const text = (r: Scalar[], name: string) => (c(name) < 0 ? "" : String(r[c(name)] ?? ""));
  return new Map(
    table.rows.map((r) => {
      const measure = text(r, "metric");
      const p = num(r, "p");
      const read: Omnibus = {
        measure,
        h: num(r, "H"),
        df: num(r, "df") ?? 0,
        p,
        q: num(r, "q"),
        p_method: p === null ? "" : methodOf(text(r, "test")),
        p_bound: /^true$/i.test(text(r, "p_is_upper_bound")),
        n: num(r, "n") ?? 0,
        n_groups: num(r, "n_groups") ?? 0,
        reason: text(r, "reason"),
      };
      return [measure, read] as const;
    }),
  );
}

/**
 * Each measure's omnibus test, by column: the run's own (`recorded`, its omnibus.csv) when it wrote one; else, for a
 * run that predates it, computed here for the measures with three or more conditions it can rank, q corrected across them.
 */
export function useOmnibus(key: string, measures: readonly { column: string; groups: readonly StripGroup[] }[], recorded: Map<string, Omnibus> | null = null): Map<string, Omnibus> {
  const sent = recorded
    ? []
    : measures
        .filter((m) => !omnibusRefusal(m.groups))
        .map((m) => ({ measure: m.column, groups: omnibusGroups(m.groups) }))
        .filter((m) => m.groups.length >= OMNIBUS_MIN);
  const query = useQuery({
    queryKey: ["omnibus", key, sent],
    queryFn: () => api.omnibus(sent),
    enabled: sent.length > 0,
    staleTime: Infinity,
  });
  if (recorded) return recorded;
  return new Map((query.data ?? []).map((o) => [o.measure, o]));
}
