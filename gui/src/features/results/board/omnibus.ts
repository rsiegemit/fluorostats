// The Kruskal–Wallis omnibus test beside the pairwise tests: with three or more conditions, whether any differs
// at all, one test per measure (the server's `stats_omnibus`, on the very samples the board draws).

import { useQuery } from "@tanstack/react-query";
import { api } from "@/api/client";
import type { Omnibus } from "@/api/types";
import type { StripGroup } from "../summaryModel";
import { primaryValues, qText, statText } from "./words";

/** The fewest conditions an omnibus test is for: two are the pairwise test itself. */
export const OMNIBUS_MIN = 3;

/** A measure's conditions as the test reads them: each one's primary samples, the conditions with none left out. */
export const omnibusGroups = (groups: readonly StripGroup[]): number[][] => groups.map(primaryValues).filter((v) => v.length > 0);

const HOW: Record<string, string> = { exact: "exact permutation p", permutation: "permutation p, seeded", "chi-squared approximation": "χ² approximation" };

/**
 * "Across all 7 conditions: Kruskal–Wallis H = 21.8 (df 6), p = 0.0013, q = 0.004 (permutation p, seeded)." Null
 * when the measure has fewer than three conditions with a value; why it was not tested when it was not.
 */
export function omnibusText(o: Omnibus | undefined): string | null {
  if (!o || o.n_groups < OMNIBUS_MIN) return null;
  const across = `Across all ${o.n_groups} conditions`;
  if (o.p === null || o.h === null) return `${across}: Kruskal–Wallis not tested${o.reason ? ` (${o.reason})` : ""}.`;
  const p = statText(o.p);
  // no random arrangement reached H: p is at most 1 / (arrangements + 1) (a sample shows no more), its q at most its value
  const ps = o.p_bound ? `p ≤ ${p}, q ≤ ${statText(o.q)}` : `p ${p.startsWith("<") ? p : `= ${p}`}, ${qText(o.q)}`;
  return `${across}: Kruskal–Wallis H = ${Number(o.h.toPrecision(3))} (df ${o.df}), ${ps} (${HOW[o.p_method] ?? o.p_method}).`;
}

/** Each measure's omnibus test, by column: measures with three or more conditions only, q corrected across them. */
export function useOmnibus(key: string, measures: readonly { column: string; groups: readonly StripGroup[] }[]): Map<string, Omnibus> {
  const sent = measures.map((m) => ({ measure: m.column, groups: omnibusGroups(m.groups) })).filter((m) => m.groups.length >= OMNIBUS_MIN);
  const query = useQuery({
    queryKey: ["omnibus", key, sent],
    queryFn: () => api.omnibus(sent),
    enabled: sent.length > 0,
    staleTime: Infinity,
  });
  return new Map((query.data ?? []).map((o) => [o.measure, o]));
}
