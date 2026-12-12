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

/**
 * The condition colours in tokens.css, as slots, each with its name: after Okabe–Ito,
 * lifted for dark; the control's neutral grey (slot 6, where earlier drafts saved it); then
 * conditions 7 to 12.
 */
export const SERIES = [
  { token: "--c-1", name: "Sky blue" },
  { token: "--c-2", name: "Bluish green" },
  { token: "--c-3", name: "Reddish purple" },
  { token: "--c-4", name: "Vermillion" },
  { token: "--c-5", name: "Yellow" },
  { token: "--c-6", name: "Lime" },
  { token: "--c-ctrl", name: "Grey" },
  { token: "--c-7", name: "Coral" },
  { token: "--c-8", name: "Amber" },
  { token: "--c-9", name: "Green" },
  { token: "--c-10", name: "Aqua" },
  { token: "--c-11", name: "Blue" },
  { token: "--c-12", name: "Rose" },
] as const;

const SERIES_TOKENS: readonly string[] = SERIES.map((s) => s.token);

/** Each slot's name: what a screen reader says for a swatch. */
export const SERIES_NAMES: readonly string[] = SERIES.map((s) => s.name);

/** How many slots there are, the control's grey included. */
export const SERIES_COUNT = SERIES_TOKENS.length;

/** The slot of the control's neutral grey: only ever the control's. */
export const CONTROL_SERIES = SERIES_TOKENS.indexOf("--c-ctrl");

/** How many colours the conditions other than the control can have; with more conditions than this they share one (MANY_SERIES). */
export const CONDITION_COLOURS = SERIES_COUNT - 1;

/** The one series every condition but the control takes when a run has more conditions than colours: the first colour, as a circle. */
export const MANY_SERIES = 0;

/** The `rank`-th condition that is not the control (0-based) as a series index, never the grey's slot; past the colours it keeps counting, so its shape can tell it apart. */
export const seriesOf = (rank: number) => (rank < CONTROL_SERIES ? rank : rank + 1);

/** A non-control series index back to its rank among the conditions. */
const rankOf = (i: number) => (i < CONTROL_SERIES ? i : i - 1);

/** The slot series `i` is drawn in: the grey for the control's, else its colour's, repeating past CONDITION_COLOURS. */
const slotOf = (i: number) => (i === CONTROL_SERIES ? CONTROL_SERIES : seriesOf(rankOf(Math.max(0, i)) % CONDITION_COLOURS));
const tokenOf = (i: number) => SERIES_TOKENS[slotOf(i)]!;

/** The name of series `i`'s colour, with its shape once the colours repeat: "Sky blue", "Sky blue, square". */
export const seriesName = (i: number) => (seriesShape(i) === "circle" ? SERIES_NAMES[slotOf(i)]! : `${SERIES_NAMES[slotOf(i)]!}, ${seriesShape(i)}`);

/** The condition colour of series `i`, as a CSS variable. */
export const seriesVar = (i: number) => `var(${tokenOf(i)})`;

/** The marker shapes, in turn: a condition past the colours gets the next one, so two conditions never look alike. */
export const SHAPES = ["circle", "square", "triangle", "diamond"] as const;
export type Shape = (typeof SHAPES)[number];

/** The shape of series `i`: a circle for the first CONDITION_COLOURS conditions and the control, then the next shape each time the colours repeat. */
export const seriesShape = (i: number): Shape => (i === CONTROL_SERIES ? "circle" : SHAPES[Math.floor(rankOf(Math.max(0, i)) / CONDITION_COLOURS) % SHAPES.length]!);

/**
 * The series of each condition, by its slot in the run's `order` (the manifest's, or the
 * folder run's natural order; names it lacks follow in turn), so a condition keeps its
 * colour on every chart, even one that lacks some conditions or lists them in another
 * order: the control, when one is named, in the neutral grey, and the others in turn from
 * the first colour, never the grey. With more conditions than colours, every one but the
 * control is MANY_SERIES: colours that repeat, or shapes cycled to tell them apart, decorate
 * without telling a reader anything the names on the axis do not (the CLI's figures follow
 * the same rule, colors.py).
 */
export function conditionSeries(names: readonly string[], control: string | null = null, order: readonly string[] = []): number[] {
  const all = [...order, ...names.filter((n) => !order.includes(n))];
  const at = control === null ? -1 : all.indexOf(control);
  const many = all.length - (at >= 0 ? 1 : 0) > CONDITION_COLOURS;
  return names.map((name) => {
    const i = all.indexOf(name);
    if (i === at) return CONTROL_SERIES;
    return many ? MANY_SERIES : seriesOf(at >= 0 && i > at ? i - 1 : i);
  });
}

/** The hex value of every condition colour, read from the live stylesheet (matplotlib cannot read CSS variables). */
export const seriesHex = (root: Element | null = documentRoot()): string[] => SERIES_TOKENS.map((name) => cssVar(name, root).toLowerCase());

/** The paper colour of series `i` (`figureSeriesHex` read once), repeating past the colours as `seriesVar` does. */
export const figureHexOf = (paper: readonly string[], i: number): string => paper[slotOf(i)] ?? "";

/** The figure palette in tokens.css, in the same order and hues: weighted for white paper, the control's darker grey. */
const FIGURE_TOKENS = SERIES_TOKENS.map((t) => t.replace("--c-", "--fig-c-"));

/** The hex value of every condition colour on paper, by slot: what a run's manifest gives matplotlib, whose figures are white. */
export const figureSeriesHex = (root: Element | null = documentRoot()): string[] => FIGURE_TOKENS.map((name) => cssVar(name, root).toLowerCase());

/** The stops of the ordered-series ramp on screen (--ramp-1 to --ramp-4) and on paper (--fig-ramp-*): gold, green, teal, blue. */
const RAMP_TOKENS = ["--ramp-1", "--ramp-2", "--ramp-3", "--ramp-4"] as const;
const FIGURE_RAMP_TOKENS = RAMP_TOKENS.map((t) => t.replace("--ramp-", "--fig-ramp-"));

/** The screen ramp's stops, read from the live stylesheet. */
export const rampStops = (root: Element | null = documentRoot()): string[] => RAMP_TOKENS.map((name) => cssVar(name, root).toLowerCase());

/** The paper ramp's stops, read from the live stylesheet: what a manifest or a figure command gives matplotlib. */
export const figureRampStops = (root: Element | null = documentRoot()): string[] => FIGURE_RAMP_TOKENS.map((name) => cssVar(name, root).toLowerCase());

const hex2 = (v: number) => Math.floor(v + 0.5).toString(16).padStart(2, "0");

/**
 * Step `i` of `n` of an ordered series (a dose or time course, `orderedSeries`) along the ramp `stops`: first stop to
 * last, evenly in sRGB, the first stop alone for one step. colors.py `ordered_ramp` computes the same steps, so a
 * series is one colour per step on the board and in the run's figures. "" when the stops are unread.
 */
export function rampHex(stops: readonly string[], i: number, n: number): string {
  if (stops.length < 2 || stops.some((s) => !HEX6.test(s))) return "";
  const rgb = stops.map((s) => hexToRgb(s).map((c) => Math.round(c * 255)));
  const at = n > 1 ? (i / (n - 1)) * (stops.length - 1) : 0;
  const k = Math.min(Math.floor(at), stops.length - 2);
  const f = at - k;
  return `#${rgb[k]!.map((a, j) => hex2(a * (1 - f) + rgb[k + 1]![j]! * f)).join("")}`;
}

/**
 * Each condition's colour from a palette: `series` its slots (the control's grey at CONTROL_SERIES), `ramp` its
 * ordered-series stops. `names` are every condition of the run in the run's order; a chart of fewer picks by name.
 * The control, when named, in the grey, which no other condition takes. When the others are an ordered series (a dose
 * or a time course, `orderedSeries`; the caller decides), each its `rampHex` step in the given order. Else the
 * categorical slots in turn, and past CONDITION_COLOURS every such condition the first slot (MANY_SERIES): their labels
 * tell them apart, where near-identical neighbouring hues would only decorate. colors.py `board_colors` draws the same
 * colours in the run's figures. "" when the palette is unread.
 */
export function pickConditionColors(names: readonly string[], ordered: boolean, control: string | null, series: readonly string[], ramp: readonly string[]): string[] {
  const others = names.filter((n) => n !== control);
  const categorical = series.filter((_, i) => i !== CONTROL_SERIES);
  return names.map((name) => {
    if (name === control) return series[CONTROL_SERIES] ?? "";
    const k = others.indexOf(name);
    if (ordered) return rampHex(ramp, k, others.length);
    return (others.length <= CONDITION_COLOURS ? categorical[k] : categorical[MANY_SERIES]) ?? "";
  });
}

/** Each condition's colour on screen (`pickConditionColors` over the live tokens): the board, Experiment, Sweep and Trend. */
export const conditionColors = (names: readonly string[], ordered: boolean, control: string | null = null, root: Element | null = documentRoot()): string[] =>
  pickConditionColors(names, ordered, control, seriesHex(root), rampStops(root));

/** Each condition's colour on white paper (`pickConditionColors` over the --fig-* tokens): what a manifest or a figure command gives matplotlib. */
export const conditionFigureColors = (names: readonly string[], ordered: boolean, control: string | null = null, root: Element | null = documentRoot()): string[] =>
  pickConditionColors(names, ordered, control, figureSeriesHex(root), figureRampStops(root));
