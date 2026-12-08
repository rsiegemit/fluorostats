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

/** How many --series-n colours tokens.css defines. */
export const SERIES_COUNT = 8;

/** The series colour for index `i` (wrapping), as a CSS variable. */
export const seriesVar = (i: number) => `var(--series-${(i % SERIES_COUNT) + 1})`;

/** The --series-n values, used only when the stylesheet cannot be read (tests). Keep in step with tokens.css. */
const SERIES_FALLBACK = ["#e69f00", "#56b4e9", "#2fbf8f", "#f0e442", "#4c8fd6", "#e2703a", "#d58bb5", "#a2abb5"];

/** The hex value of every series colour, read from the live stylesheet (matplotlib cannot read CSS variables). */
export function seriesHex(root: Element | null = documentRoot()): string[] {
  return SERIES_FALLBACK.map((fallback, i) => {
    const v = cssVar(`--series-${i + 1}`, root).toLowerCase();
    return /^#[0-9a-f]{6}$/.test(v) ? v : fallback;
  });
}
