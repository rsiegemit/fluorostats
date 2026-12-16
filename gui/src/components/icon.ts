// The icon scale: every lucide icon takes one of these sizes and strokes, so icons read as one
// set and sit on the 4-pt grid. Spread one on the icon: <X {...ICON} />.

/** Small: a mark inside a tag, a table cell or a dense row. */
export const ICON_SM = { size: 12, strokeWidth: 1.75 } as const;
/** The default: in a button, a menu item, a row. */
export const ICON = { size: 14, strokeWidth: 1.75 } as const;
/** Large: the top bar, a toolbar, a palette row. */
export const ICON_LG = { size: 16, strokeWidth: 1.75 } as const;
/** Display: an empty state's or a drop target's picture. */
export const ICON_XL = { size: 20, strokeWidth: 1.5 } as const;
/** A small glyph that must hold its weight (a check, a close cross): the stroke one step heavier. */
export const ICON_SM_STRONG = { size: 12, strokeWidth: 2 } as const;
export const ICON_STRONG = { size: 14, strokeWidth: 2 } as const;

/** A size on the scale, for a component that draws its own glyph at icon size (a spinner, a file kind's icon). */
export type IconSize = (typeof ICON_SM | typeof ICON | typeof ICON_LG | typeof ICON_XL)["size"];
