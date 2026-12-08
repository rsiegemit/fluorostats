// Condition colours: the --series-n tokens, resolved to hex for the manifest
// (matplotlib cannot read CSS variables).

import { SERIES_COUNT } from "./model";

/** The tokens' values, used when the stylesheet cannot be read (tests). Keep in step with tokens.css. */
const FALLBACK = ["#e69f00", "#56b4e9", "#2fbf8f", "#f0e442", "#4c8fd6", "#e2703a", "#d58bb5", "#a2abb5"];

export const seriesVar = (i: number) => `var(--series-${(i % SERIES_COUNT) + 1})`;

const HEX = /^#[0-9a-f]{6}$/i;

/** The hex value of every series colour, read from the live stylesheet. */
export function seriesHex(root: Element | null = typeof document === "undefined" ? null : document.documentElement): string[] {
  const style = root ? getComputedStyle(root) : null;
  return FALLBACK.map((fallback, i) => {
    const v = style?.getPropertyValue(`--series-${i + 1}`).trim().toLowerCase() ?? "";
    return HEX.test(v) ? v : fallback;
  });
}
