// An exported figure's size and caption. The preview is drawn at a fixed scale of the
// real size, so the PNG scale that reaches EXPORT_DPI follows from it.

import { figureHexOf, figureSeriesHex } from "@/lib/color";
import { joinItems, listItem } from "@/lib/listItems";
import { crowded } from "./labelLayout";
import { columnBand, journalSides } from "./dotScales";
import type { Contrast, MetricSpec, StripGroup } from "../summaryModel";
import type { Pair } from "./compare";
import { correctionPhrase, deltaText, qText, samplesText, type TestFamily } from "./words";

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
  format: "png" | "svg";
}

/** The width a figure of `n` conditions starts at: one column holds five, 1.5 columns eight, more take two. */
export const startWidth = (n: number): FigureOptions["width"] => (n <= HOLDS.one ? "one" : n <= HOLDS.wide ? "wide" : "two");

/**
 * A wider figure to suggest when the names of `groups` would be angled or cut at this
 * size (`labelLayout`), with its label; null when they fit, or at the widest already.
 */
export function widerFigure(names: readonly string[], o: Pick<FigureOptions, "width" | "pt">): { width: FigureOptions["width"]; label: string } | null {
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
const MM_PER_INCH = 25.4;
const PT_PER_INCH = 72;
const MM_PER_PT = MM_PER_INCH / PT_PER_INCH;
/** The PNG's resolution: the library's (pubfig.EXPORT_DPI, held equal by tests/test_pubfig.py). */
export const EXPORT_DPI = 600;
/** A figure's height as a share of its width. */
const FIGURE_ASPECT = 0.72;

/** The preview's size in px, its text size in px, and the PNG scale that gives EXPORT_DPI. */
export function figureSize(o: Pick<FigureOptions, "width" | "pt">): { w: number; h: number; fontPx: number; pngScale: number } {
  const mm = FIGURE_WIDTHS[o.width].mm;
  const k = Math.min(PX_PER_MM, PREVIEW_MAX_W / mm);
  const w = Math.round(mm * k);
  return { w, h: Math.round(w * FIGURE_ASPECT), fontPx: o.pt * MM_PER_PT * k, pngScale: EXPORT_DPI / MM_PER_INCH / k };
}

/** The caption saved beside the figure: what is drawn, the sizes, and the marked test as the run reported it. */
export function figureCaption(metric: MetricSpec, groups: readonly StripGroup[], test: Contrast | null, family: TestFamily): string {
  const size = (g: StripGroup) => {
    const lacking = g.nPrimary - g.n;
    const counted = lacking > 0 ? `${g.n} of ${samplesText(g.nPrimary)} (${lacking} without a value)` : samplesText(g.n);
    return `${g.name}, ${counted}${g.nAux ? `, and ${g.nAux} extra field${g.nAux === 1 ? "" : "s"}` : ""}`;
  };
  const unit = metric.format === "percent" ? "%" : metric.format === "fold" ? "×" : metric.unit;
  const title = unit && !metric.label.includes(unit) ? `${metric.label} (${unit})` : metric.label;
  const hollow = groups.some((g) => g.nAux > 0) ? "; hollow dots are extra fields, drawn but not in the means or tests" : "";
  const lines = [`${title}. Each dot is one sample (one stack); bars are the condition means${hollow}. ${groups.map(size).join("; ")}.`];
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
