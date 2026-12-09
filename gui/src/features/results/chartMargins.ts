// The one set of margins round every chart's plot: the room its ticks, axis titles and labels take,
// on the 4-pt grid of the space tokens. A chart sets only its left gutter (as wide as its
// tick labels or row names), and names the reason when it needs more room on another side.

/** The grid's step: --space-1. */
export const GRID = 4;

export interface Margins {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

/** Above the plot, right of it, and below it for the ticks and the axis title. */
export const FRAME = { top: 3 * GRID, right: 4 * GRID, bottom: 11 * GRID } as const;

/** A chart's margins: the shared frame, its own left gutter, and any side it needs wider. */
export const frame = (left: number, wider: Partial<Margins> = {}): Margins => ({ ...FRAME, left, ...wider });
