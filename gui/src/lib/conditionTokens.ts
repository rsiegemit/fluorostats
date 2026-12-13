// The condition colours as design tokens, from src/fluorostats/condition_colors.json, the one palette the engine's
// figures draw from too (colors.py FIGURE_SERIES, FIGURE_RAMP): a condition is one colour on the board and on paper.
import palette from "../../../src/fluorostats/condition_colors.json";
import { RAMP_TOKENS, SERIES } from "./color";

/** The control's greys earlier runs wrote into their manifests (`legacy` palettes): no colour anyone chose. */
export const LEGACY_GREYS = palette.legacy.map((p) => p.series[palette.control_slot]!);

/** Set every condition token on `root` (the document's root, before the interface shows): `SERIES`' slots in the palette's order, then the ramp's stops. */
export function applyConditionTokens(root: HTMLElement): void {
  SERIES.forEach(({ token }, i) => root.style.setProperty(token, palette.series[i]!));
  RAMP_TOKENS.forEach((token, i) => root.style.setProperty(token, palette.ramp[i]!));
}
