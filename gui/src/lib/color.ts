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

/** The condition colours in tokens.css, in order: Okabe–Ito lifted for dark, then the control's neutral grey. */
const SERIES_TOKENS = ["--c-1", "--c-2", "--c-3", "--c-4", "--c-5", "--c-6", "--c-ctrl"] as const;

/** How many condition colours there are. */
export const SERIES_COUNT = SERIES_TOKENS.length;

/** The index of the control's neutral grey among the condition colours. */
export const CONTROL_SERIES = SERIES_TOKENS.indexOf("--c-ctrl");

/** The condition colour for index `i` (wrapping), as a CSS variable. */
export const seriesVar = (i: number) => `var(${SERIES_TOKENS[i % SERIES_COUNT]})`;

/**
 * The colour index of each condition, in condition order: the control, when one is named,
 * in the neutral grey and the others in turn from the first colour. With no control each
 * condition keeps its place in the order.
 */
export function conditionSeries(names: readonly string[], control: string | null = null): number[] {
  const at = control === null ? -1 : names.indexOf(control);
  return names.map((_, i) => (i === at ? CONTROL_SERIES : at >= 0 && i > at ? i - 1 : i));
}

/** The condition colours' values, used only when the stylesheet cannot be read (tests). Keep in step with tokens.css. */
const SERIES_FALLBACK = ["#62b6e8", "#2fb58a", "#eaa53a", "#3f8fd6", "#e3743c", "#e8dc5a", "#a39e95"];

/** The hex value of every condition colour, read from the live stylesheet (matplotlib cannot read CSS variables). */
export function seriesHex(root: Element | null = documentRoot()): string[] {
  return SERIES_FALLBACK.map((fallback, i) => {
    const v = cssVar(SERIES_TOKENS[i]!, root).toLowerCase();
    return /^#[0-9a-f]{6}$/.test(v) ? v : fallback;
  });
}
