// The condition colours as design tokens, from the package's condition_colors.json as the running engine serves it
// (`lib/vocabulary`; the built-in copy until it answers), the one palette the engine's figures draw from too
// (colors.py FIGURE_SERIES, FIGURE_RAMP): a condition is one colour on the board and on paper.
import { RAMP_TOKENS, SERIES } from "./color";
import { vocabulary } from "./vocabulary";

/** The control's greys earlier runs wrote into their manifests (`legacy` palettes): no colour anyone chose. */
export const legacyGreys = (): string[] => {
  const palette = vocabulary().condition_colors;
  return palette.legacy.map((p) => p.series[palette.control_slot]!);
};

/** Set every condition token on `root` (the document's root: before the interface shows, and again once the server's
    palette is read): `SERIES`' slots in the palette's order, then the ramp's stops. */
export function applyConditionTokens(root: HTMLElement): void {
  const palette = vocabulary().condition_colors;
  SERIES.forEach(({ token }, i) => root.style.setProperty(token, palette.series[i]!));
  RAMP_TOKENS.forEach((token, i) => root.style.setProperty(token, palette.ramp[i]!));
}
