// An estimate with its interval, a signed number, a measure's axis and a method's name: as every view of a method
// command's results (agreement, scoring, trends) writes them.

import { type AnalysisId, type Scalar, type Table } from "@/api/types";
import { fmtValue, MISSING, realMinus } from "@/lib/format";
import { metricInfo, labelWithUnit } from "@/lib/metrics";
import { num } from "./tableCells";

/** Values under this are written to three significant figures (`signed`), at most `MAX_DECIMALS` decimals. */
const SMALL = 0.1;
const MAX_DECIMALS = 10;

/** A number as `fmtValue` gives it, with the real minus: "−0.079"; a value that rounds to zero is "0", with no sign. */
export function signed(v: number | null | undefined): string {
  // below 0.1 the decimals reach three significant figures, so a small bound reads "0.000340", never "0"
  const a = Math.abs(v ?? 0);
  const t = fmtValue(v, a > 0 && a < SMALL ? Math.min(MAX_DECIMALS, Math.ceil(-Math.log10(a)) + 2) : undefined);
  return /^-?0(\.0*)?$/.test(t) ? "0" : realMinus(t);
}

/** An estimate with its confidence interval. */
export interface Estimate {
  value: number | null;
  low: number | null;
  high: number | null;
}

export const estimate = (t: Table, r: Scalar[], name: string): Estimate => ({ value: num(t, r, name), low: num(t, r, `${name}_ci_low`), high: num(t, r, `${name}_ci_high`) });

/** "0.12 (0.03 to 0.21)": an estimate and its interval in words. */
export function estimateText(e: Estimate): string {
  if (e.value === null) return MISSING;
  const ci = e.low !== null && e.high !== null ? ` (${signed(e.low)} to ${signed(e.high)})` : "";
  return `${signed(e.value)}${ci}`;
}

/** A measure's axis title, with its unit. */
export const metricAxis = (metric: string, tool: AnalysisId | null = null) => {
  const info = metricInfo(metric, tool);
  return { title: (info.format === "number" ? labelWithUnit(info.label, info.unit) : info.label), format: info.format };
};

/** A method (a column of the table agreed on) by the one name every view gives it: its measure's label. */
export const methodName = (column: string, tool: AnalysisId | null = null) => metricInfo(column, tool).label;
