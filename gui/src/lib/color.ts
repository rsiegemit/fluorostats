// Colours: hex parsing, reading the design tokens of tokens.css, and the series palette.

const HEX6 = /^#?([0-9a-f]{6})$/i;

/** A ``#rrggbb`` colour as 0–1 RGB; white when it is not one. */
export function hexToRgb(hex: string): [number, number, number] {
  const m = HEX6.exec(hex.trim());
  if (!m) return [1, 1, 1];
  const n = parseInt(m[1]!, 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

const documentRoot = () => (typeof document === "undefined" ? null : document.documentElement);

/** The value of the CSS custom property `name` on `root`, trimmed; "" when unset or unreadable. */
export function cssVar(name: string, root: Element | null = documentRoot()): string {
  return root ? getComputedStyle(root).getPropertyValue(name).trim() : "";
}

/** The condition colours in tokens.css, in order: after Okabe–Ito, lifted for dark, then the control's neutral grey. */
const SERIES_TOKENS = ["--c-1", "--c-2", "--c-3", "--c-4", "--c-5", "--c-6", "--c-ctrl"] as const;

/** Each condition colour's name, in SERIES_TOKENS order: what a screen reader says for a swatch. */
export const SERIES_NAMES = ["Sky blue", "Bluish green", "Violet", "Vermillion", "Reddish purple", "Yellow", "Grey"] as const;

/** How many condition colours there are. */
export const SERIES_COUNT = SERIES_TOKENS.length;

/** The index of the control's neutral grey among the condition colours. */
export const CONTROL_SERIES = SERIES_TOKENS.indexOf("--c-ctrl");

/** The condition colour for index `i` (wrapping), as a CSS variable. */
export const seriesVar = (i: number) => `var(${SERIES_TOKENS[i % SERIES_COUNT]})`;

/**
 * The colour index of each condition, by its slot in the run's `order` (the manifest's;
 * names it lacks follow in turn), so a condition keeps its colour on every chart, even one
 * that lacks some conditions or lists them in another order: the control, when one is
 * named, in the neutral grey and the others in turn from the first colour. With no control
 * each condition keeps its place in the order.
 */
export function conditionSeries(names: readonly string[], control: string | null = null, order: readonly string[] = []): number[] {
  const all = [...order, ...names.filter((n) => !order.includes(n))];
  const at = control === null ? -1 : all.indexOf(control);
  return names.map((name) => {
    const i = all.indexOf(name);
    return i === at ? CONTROL_SERIES : at >= 0 && i > at ? i - 1 : i;
  });
}

/** The hex value of every condition colour, read from the live stylesheet (matplotlib cannot read CSS variables). */
export const seriesHex = (root: Element | null = documentRoot()): string[] => SERIES_TOKENS.map((name) => cssVar(name, root).toLowerCase());

/** The figure palette in tokens.css, in the same order and hues: weighted for white paper, the control's darker grey. */
const FIGURE_TOKENS = ["--fig-c-1", "--fig-c-2", "--fig-c-3", "--fig-c-4", "--fig-c-5", "--fig-c-6", "--fig-c-ctrl"] as const;

/** The hex value of every condition colour on paper: what a run's manifest gives matplotlib, whose figures are white. */
export const figureSeriesHex = (root: Element | null = documentRoot()): string[] => FIGURE_TOKENS.map((name) => cssVar(name, root).toLowerCase());
