// A quant3d run with "Spheroid shells and depth" (--spheroid-geometry): its spheroid_profile.csv, one row per file,
// profile ("shell" or "depth") and bin, charted as each condition's mean nucleus density per bin.

import type { Scalar, Table } from "@/api/types";
import { conditionSeries } from "@/lib/color";
import { asFinite } from "@/lib/format";
import { groupOrder, meanSem, type ProfileSeries } from "./summaryModel";

/** The file --spheroid-geometry writes beside per_file.csv (report.py SPHEROID_PROFILE). */
export const SPHEROID_PROFILE = "spheroid_profile.csv";

/** Its two profiles: by shell, core (1) to rim, and by band below the spheroid's top surface. */
export const PROFILES = ["shell", "depth"] as const;
export type SpheroidProfile = (typeof PROFILES)[number];

/** The bins a profile has in the table, in order (1 = the core, or the top band). */
export function profileBins(table: Table, profile: SpheroidProfile): number[] {
  const pi = table.columns.indexOf("profile");
  const bi = table.columns.indexOf("bin");
  const bins = table.rows.filter((r) => r[pi] === profile).map((r) => asFinite(r[bi]));
  return [...new Set(bins.filter((b): b is number => b !== null))].sort((a, b) => a - b);
}

/**
 * Each condition's mean ± SEM nucleus density per bin of `profile`, over its files with a value: one line per condition,
 * in the board's order and colours. A bin no nucleus could be counted in (no volume there) has no value, never a 0.
 */
export function spheroidSeries(table: Table, profile: SpheroidProfile, order: readonly string[] = [], control: string | null = null): ProfileSeries[] {
  const at = (name: string) => table.columns.indexOf(name);
  const [ci, pi, bi, di, fi] = [at("condition"), at("profile"), at("bin"), at("density_per_mm3"), at("file")];
  if ([ci, pi, bi, di].some((i) => i < 0)) return [];
  const rows = table.rows.filter((r) => r[pi] === profile);
  const names = groupOrder([...new Set(rows.map((r) => String(r[ci] ?? "")))], order);
  const colours = conditionSeries(names, control, order);
  const bins = profileBins(table, profile);
  return names.map((name, i) => {
    const mine = rows.filter((r) => String(r[ci] ?? "") === name);
    const points = bins.flatMap((bin) => {
      const values = mine.filter((r) => asFinite(r[bi]) === bin).flatMap((r: Scalar[]) => asFinite(r[di]) ?? []);
      return values.length ? [{ depth: bin, ...meanSem(values) }] : [];
    });
    const files = new Set(mine.map((r) => (fi >= 0 ? String(r[fi]) : "")));
    return { name, series: colours[i]!, n: files.size, points };
  });
}
