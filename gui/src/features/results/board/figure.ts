// An exported figure's size and caption. The preview is drawn at a fixed scale of the
// real size, so the PNG scale that reaches EXPORT_DPI follows from it.

import { figureHexOf, figureSeriesHex } from "@/lib/color";
import type { Variant } from "@/api/types";
import { joinItems, listItem } from "@/lib/listItems";
import { axisTitle } from "@/lib/metrics";
import { crowded, MOST_COLUMNS } from "./labelLayout";
import { columnBand, journalSides } from "./dotScales";
import type { Contrast, MetricSpec, StripGroup } from "../summaryModel";
import type { Pair } from "./compare";
import { boundSpan, correctionPhrase, deltaText, qText, samplesText, type TestFamily } from "./words";

/** A journal's column widths (mm), and how many conditions each starts holding (`startWidth`). */
const COLUMN_MM = { one: 85, wide: 114, two: 174 } as const;
const HOLDS = { one: 5, wide: 8 } as const;

export const FIGURE_WIDTHS = {
  one: { label: `One column, ${COLUMN_MM.one} mm`, mm: COLUMN_MM.one },
  wide: { label: `1.5 columns, ${COLUMN_MM.wide} mm`, mm: COLUMN_MM.wide },
  two: { label: `Two columns, ${COLUMN_MM.two} mm`, mm: COLUMN_MM.two },
} as const;

export interface FigureOptions {
  kind: "dots" | "box";
  width: keyof typeof FIGURE_WIDTHS;
  /** Text size in points. */
  pt: number;
  dots: boolean;
  values: boolean;
  counts: boolean;
  pair: Pair | null;
  /** Gridlines behind the data: off by default, as journals print. */
  grid: boolean;
  /** Every value as a fold of the reference condition's mean (the control, else the first): the paper's fold-change view. */
  fold: boolean;
  format: "png" | "svg" | "pdf";
}

/** Whether the figure command can draw a kind from a table of `columns`, its group and measure given: every
    column the kind reads by default is there (a per-sample table has no effect sizes for a forest plot). */
export const kindApplies = (variant: Pick<Variant, "required" | "defaults">, columns: readonly string[], given: readonly string[]) =>
  (variant.required ?? []).every((name) => given.includes(name) || (typeof variant.defaults[name] === "string" && columns.includes(variant.defaults[name] as string)));

/** The width a figure of `n` conditions starts at: one column holds five, 1.5 columns eight, more take two. */
export const startWidth = (n: number): FigureOptions["width"] => (n <= HOLDS.one ? "one" : n <= HOLDS.wide ? "wide" : "two");

/**
 * A wider figure to suggest when the names of `groups` would be angled or cut at this
 * size (`labelLayout`), with its label; null when they fit, at the widest already, or
 * when there are too many conditions for columns (the figure is drawn in rows, names whole).
 */
export function widerFigure(names: readonly string[], o: Pick<FigureOptions, "width" | "pt">): { width: FigureOptions["width"]; label: string } | null {
  if (names.length > MOST_COLUMNS) return null;
  const order = Object.keys(FIGURE_WIDTHS) as FigureOptions["width"][];
  const fits = (width: FigureOptions["width"]) => {
    const size = figureSize({ ...o, width });
    const sides = journalSides(size.fontPx);
    return !crowded(names, columnBand(size.w, names.length, sides), sides.namePx);
  };
  if (fits(o.width)) return null;
  const wider = order.slice(order.indexOf(o.width) + 1);
  const to = wider.find(fits) ?? wider.at(-1);
  return to ? { width: to, label: FIGURE_WIDTHS[to].label } : null;
}

/** Preview pixels per millimetre, at most; wide figures are drawn smaller to fit the sheet. */
const PX_PER_MM = 6;
const PREVIEW_MAX_W = 680;
export const MM_PER_INCH = 25.4;
export const PT_PER_INCH = 72;
const MM_PER_PT = MM_PER_INCH / PT_PER_INCH;
/** The PNG's resolution: the library's (pubfig.EXPORT_DPI, held equal by tests/test_pubfig.py). */
export const EXPORT_DPI = 600;
/** A figure's height as a share of its width. */
const FIGURE_ASPECT = 0.72;

/** The preview's size in px, its text size in px, the PNG scale that gives EXPORT_DPI, and the PDF's points per px (its page the real width). */
export function figureSize(o: Pick<FigureOptions, "width" | "pt">): { w: number; h: number; fontPx: number; pngScale: number; ptScale: number } {
  const mm = FIGURE_WIDTHS[o.width].mm;
  const k = Math.min(PX_PER_MM, PREVIEW_MAX_W / mm);
  const w = Math.round(mm * k);
  return { w, h: Math.round(w * FIGURE_ASPECT), fontPx: o.pt * MM_PER_PT * k, pngScale: EXPORT_DPI / MM_PER_INCH / k, ptScale: mm / MM_PER_PT / w };
}

/**
 * The measure as a fold of `reference`'s mean: each sample and mean divided by it, the axis named so ("Volume
 * fraction ÷ mean of GelMA"). Null when the reference has no mean above 0, where a fold means nothing.
 */
export function foldOn(metric: MetricSpec, groups: readonly StripGroup[], reference: string | null): { metric: MetricSpec; groups: StripGroup[] } | null {
  const ref = groups.find((g) => g.name === reference && g.mean !== null) ?? groups.find((g) => g.mean !== null);
  const base = ref?.mean ?? null;
  if (!ref || base === null || !(base > 0)) return null;
  return {
    metric: { ...metric, format: "fold", unit: "", label: `${metric.label} ÷ mean of ${ref.name}` },
    groups: groups.map((g) => ({ ...g, mean: g.mean === null ? null : g.mean / base, points: g.points.map((p) => ({ ...p, value: p.value / base })) })),
  };
}

/** The caption saved beside the figure: what is drawn, the sizes, and the marked test as the run reported it. */
export function figureCaption(metric: MetricSpec, groups: readonly StripGroup[], test: Contrast | null, family: TestFamily, o: Pick<FigureOptions, "kind" | "dots"> = { kind: "dots", dots: true }): string {
  const size = (g: StripGroup) => {
    const lacking = g.nPrimary - g.n;
    // a value beyond the depths sampled is right-censored, not missing: said apart, with its bound
    const censored = Math.min(lacking, g.censoredAbove ?? 0);
    const why = [censored ? `${censored} beyond the stack${g.censorBound != null ? `, λ > ${boundSpan(g.censorBound, g.censorBoundTop, (v) => String(Number(v.toPrecision(3))))} µm` : ""}` : "", lacking - censored ? `${lacking - censored} without a value` : ""].filter(Boolean).join("; ");
    const counted = lacking > 0 ? `${g.n} of ${samplesText(g.nPrimary)} (${why})` : samplesText(g.n);
    return `${g.name}, ${counted}${g.nAux ? `, and ${g.nAux} extra field${g.nAux === 1 ? "" : "s"}` : ""}`;
  };
  const title = axisTitle(metric);
  const hollow = groups.some((g) => g.nAux > 0) && o.dots ? "; hollow dots are extra fields, drawn but not in the means or tests" : "";
  // say what the marks are: a box plot's boxes, a dot plot's mean bars
  const marks = o.kind === "box" ? "boxes span the first to third quartile with the median across, whiskers reach the furthest sample within 1.5 box heights" : "lines mark the condition means (a condition of one sample has its dot alone)";
  const dots = o.dots ? "Each dot is one sample (one stack); " : "";
  const lead = `${dots}${marks}${hollow}`;
  const lines = [`${title}. ${lead.charAt(0).toUpperCase()}${lead.slice(1)}. ${groups.map(size).join("; ")}.`];
  if (test) {
    lines.push(`${test.a} against ${test.b}: ${test.test || "Mann-Whitney U, two-sided"}, Cliff's δ ${deltaText(test.delta)}, ${qText(test.p, "p")}, ${qText(test.q)} (${correctionPhrase(family)}).`);
  }
  return `${lines.join(" ")}\n`;
}

/**
 * The figure command's --order and --colors for `groups`: the board's order, each condition
 * in its paper colour from the one condition map (a recoloured control in the user's), so
 * the command's PDF matches the screen. A name holding a comma is quoted (`listItem`).
 */
export function figureCommandColors(groups: readonly Pick<StripGroup, "name" | "series" | "color">[], paper: readonly string[] = figureSeriesHex()): { order: string; colors: string } {
  return {
    order: joinItems(groups.map((g) => g.name)),
    colors: groups.map((g) => `${listItem(g.name)}=${g.color ?? figureHexOf(paper, g.series)}`).join(", "),
  };
}
