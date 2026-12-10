// An exported figure's size and caption. The preview is drawn at a fixed scale of the
// real size, so the PNG scale that reaches 600 dpi follows from it.

import { figureSeriesHex } from "@/lib/color";
import type { Contrast, MetricSpec, StripGroup } from "../summaryModel";
import type { Pair } from "./compare";
import { correctionPhrase, deltaText, qText, samplesText, type TestFamily } from "./words";

export const FIGURE_WIDTHS = {
  one: { label: "One column, 85 mm", mm: 85 },
  wide: { label: "1.5 columns, 114 mm", mm: 114 },
  two: { label: "Two columns, 174 mm", mm: 174 },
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

/** Preview pixels per millimetre, at most; wide figures are drawn smaller to fit the sheet. */
const PX_PER_MM = 6;
const PREVIEW_MAX_W = 680;
const MM_PER_PT = 25.4 / 72;
const DPI = 600;

/** The preview's size in px, its text size in px, and the PNG scale that gives 600 dpi. */
export function figureSize(o: Pick<FigureOptions, "width" | "pt">): { w: number; h: number; fontPx: number; pngScale: number } {
  const mm = FIGURE_WIDTHS[o.width].mm;
  const k = Math.min(PX_PER_MM, PREVIEW_MAX_W / mm);
  const w = Math.round(mm * k);
  return { w, h: Math.round(w * 0.72), fontPx: o.pt * MM_PER_PT * k, pngScale: DPI / 25.4 / k };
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
 * the command's PDF matches the screen. A name holding a comma cannot be listed; the
 * command then colours it itself.
 */
export function figureCommandColors(groups: readonly Pick<StripGroup, "name" | "series" | "color">[], paper: readonly string[] = figureSeriesHex()): { order: string; colors: string } {
  const listable = groups.filter((g) => !g.name.includes(","));
  return {
    order: listable.map((g) => g.name).join(", "),
    colors: listable.map((g) => `${g.name}=${g.color ?? paper[g.series % paper.length]}`).join(", "),
  };
}
