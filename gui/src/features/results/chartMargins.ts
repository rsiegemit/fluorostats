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

// The rest of a chart's geometry, named once: an SVG attribute in a chart writes no bare
// number (styles/literals.test.ts reads every one).

/** An axis's words (px): a y tick label's right edge left of the axis, an x tick label's baseline below it, the x title's baseline above the chart's foot, the rotated y title's centre from the left edge. */
export const AXIS = { yLabelGap: 2 * GRID, xLabelDrop: 4 * GRID, titleInset: 6, yTitleX: 14 } as const;

/** Between a mark or a line and the words that name it (px). */
export const LABEL_GAP = 6;

/** Mark radii (px): a sample's dot, a point on a curve, a curve's small step point, a marked answer, a paired readout, the hover target round a dot. */
export const MARK_R = { dot: 4.5, point: 4, step: 3, answer: 6, paired: 5, hit: 11 } as const;

/** The key at the left of a chart's row (px): its colour swatch's centre and radius, and where its words start. */
export const LEGEND = { swatchX: 10, r: 4, textX: 20 } as const;

/** A key's drawn swatch (px): a short line, a line with a mark on it, a mark in its box, a dot's box. */
export const SWATCH = { line: { w: 22, h: 10 }, markedLine: { w: 26, h: 12 }, mark: { w: 16, h: 14 }, box: 14, dot: 12 } as const;

/** A loading placeholder's size (px), about the chart or view it stands in for, so the page does not jump when it arrives:
    every `<Skeleton>` takes its size from here (literals.test.ts). */
export const PLACEHOLDER = {
  objects: 200,
  profiles: 300,
  means: 160,
  runTitle: { h: 34, w: 320 },
  run: 220,
  summary: 120,
  sweep: 300,
  table: 120,
  command: 160,
  channels: 64,
  display: { block: 96, panel: 120 },
  /** One line of text in a list or a panel. */
  line: 14,
  runRow: 46,
  jobRow: 44,
  tableRow: 22,
  settingRow: 22,
  resultRow: 16,
  sheet: { title: { w: 160, h: 16 }, line: 12 },
  blankPicker: { w: 150, h: 28 },
  volume: { w: 220, h: 10 },
} as const;

/** The narrowest each chart is drawn (px): narrower, its labels collide. */
export const MIN_WIDTH = { chart: 320, dots: 300, plan: 280, journal: 260, strip: 240 } as const;

/** How far a value axis reaches past its values, as a share of their range: a strip plot's dots, the journal chart's, any other axis. */
export const DOMAIN_PAD = { strip: 0.12, journal: 0.08, axis: 0.06 } as const;

/** How many ticks an axis aims for: a value axis, the journal chart's, a depth or size axis, the rose's rings. */
export const TICKS = { value: 5, journal: 4, along: 6, rings: 3 } as const;
