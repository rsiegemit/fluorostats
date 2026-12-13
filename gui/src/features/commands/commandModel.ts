// The table and stack commands (stats, power, figure, agreement, validate, project, render) as the
// dialogs that run them see them: which settings a command or figure kind shows,
// what they start at, what a table offers its column settings, and where the
// outputs go. Pure functions; the catalog (`GET /api/commands`) owns every fact.

import { type AnalysisId, type Command, type CommandId, type Param, ROLE, type Table, type Variant } from "@/api/types";
import { defaultValues, type SettingValues, type TableContext } from "@/components";
import { columnOptions } from "@/components/settingsModel";
import { typeColumns } from "@/features/results/tableModel";
import { fileLabel, type FileLabels } from "@/features/results/columnNames";
import { basename, upperFirst } from "@/lib/format";
import { joinItems, splitItems } from "@/lib/listItems";
import { trendMinGroups } from "@/lib/trendMin";
import { axisTitle, columnMetric, inProse, isKnownMeasure, isMeasureAnywhere, measureValidityFilters, metricInfo, twinShownInstead, validityFilters } from "@/lib/metrics";
import { conditionSeries, figureRampStops, rampHex } from "@/lib/color";
import { groupOrder } from "@/features/results/summaryModel";
import { figureCommandColors } from "@/features/results/board/figure";
import { TOOLS } from "@/features/results/board/tools";
import type { ParentRun } from "./CommandDialog";
import { type Quantity, quantitiesIn } from "./quantities";
import { censoredRows, compareDefaults, trendDefaults, trendLeftOut, type LeftOut } from "./trendDefaults";

const COMMAND_IDS: readonly string[] = ["stats", "power", "figure", "project", "render", "agreement", "validate", "join"] satisfies CommandId[];

export const isCommandId = (t: unknown): t is CommandId => typeof t === "string" && COMMAND_IDS.includes(t);

/**
 * The first of `candidates` that `columns` has, spelt as the table spells it: an exact match
 * first, else one that differs only in case or in spaces around it ("Condition", " GROUP "),
 * as a table written by hand or another program may name it.
 */
export function firstPresent(candidates: readonly unknown[], columns: readonly string[]): string | null {
  const names = candidates.filter((c): c is string => typeof c === "string");
  const exact = names.find((c) => columns.includes(c));
  if (exact !== undefined) return exact;
  const fold = (s: string) => s.trim().toLocaleLowerCase();
  for (const c of names) {
    const found = columns.find((col) => fold(col) === fold(c));
    if (found !== undefined) return found;
  }
  return null;
}

/**
 * The column a table's groups most likely come from when none is named like one: a text column
 * whose values repeat (more than one group, fewer groups than rows), the one with the fewest
 * groups; null when no column looks like it, and the user is asked.
 */
export function guessGroupColumn(table: Table): string | null {
  const text = typeColumns(table).filter((c) => c.type === "text");
  const counted = text.map((c) => ({ name: c.name, n: distinct(table, c.index).length })).filter(({ n }) => n >= 2 && n < table.rows.length);
  counted.sort((a, b) => a.n - b.n);
  return counted[0]?.name ?? null;
}

/** The settings a command (or one of its figure kinds) shows. */
export const formParams = (cmd: Command, variant: Variant | null): Param[] =>
  variant ? cmd.params.filter((p) => variant.takes.includes(p.name)) : cmd.params;

/** Where a column setting starts: the kind's own default, else the command's fallback columns, when the table has it. */
function columnStart(cmd: Command, variant: Variant | null, name: string, columns: readonly string[]): string | null {
  return firstPresent([variant?.defaults[name], ...(cmd.column_defaults[name] ?? [])], columns);
}

/**
 * The kinds of figure offered for a table of `columns`: a kind is left out when the table lacks a column the
 * server says it is offered with (`offered_with`: a stain column for Measures by stain, which a depth run's
 * tables have none of). Every kind with no table (`columns` empty), and the chosen one (`keep`), always stays.
 */
export function drawableVariants(cmd: Command, columns: readonly string[], keep: string | null = null): Variant[] {
  if (!columns.length) return cmd.variants;
  return cmd.variants.filter((v) => v.id === keep || (v.offered_with ?? []).every((c) => columns.includes(c)));
}

/**
 * Each group's quantity in the series (`quantitiesIn`, units converted: "4 h" and "1 day" are 4 and 24 hours):
 * the first place in their names where the quantities differ ("Gel B 1.5%" → 1.5 %; "Run024", "Run024_c25" →
 * none, 25); none for a name without one there (a base material, a blank).
 */
function seriesQuantities(groups: readonly string[]): (Quantity | null)[] {
  const all = groups.map(quantitiesIn);
  const at = (i: number) => all.map((qs) => qs[i] ?? null);
  const longest = Math.max(0, ...all.map((qs) => qs.length));
  const differ = (i: number) => new Set(at(i).map((q) => (q ? `${q.kind} ${q.value}` : null))).size > 1;
  const place = Array.from({ length: longest }, (_, i) => i).find(differ);
  return at(place ?? 0);
}

/** Each group's number in the series, in its kind's base unit (hours, mol/L, %, °C); none for a name without one. */
export const seriesNumbers = (groups: readonly string[]): (number | null)[] => seriesQuantities(groups).map((q) => q?.value ?? null);

/**
 * The order a trend starts in, for the user to check: the control first, then the groups
 * named without a number (a base gel, at zero), then by the number in their names
 * ("Day 2" before "Day 14", `seriesNumbers`); groups that tie keep the table's order.
 */
export function trendOrder(groups: readonly string[], control: string | null): string[] {
  const numbers = seriesNumbers(groups);
  const rank = (i: number) => (groups[i] === control ? -Infinity : (numbers[i] ?? -Number.MAX_VALUE));
  return groups
    .map((g, i) => ({ g, i }))
    .sort((a, b) => rank(a.i) - rank(b.i) || a.i - b.i)
    .map(({ g }) => g);
}

/**
 * Why a group starts the order (`trendOrder`) when it alone has no number in its name and no control was chosen: the
 * dialog says so, so the base is never put first silently. Null otherwise.
 */
export function baseFirstNote(values: SettingValues, control: string | null): string | null {
  const order = typeof values.order === "string" ? splitItems(values.order) : [];
  if (control !== null || order.length < trendMinGroups()) return null;
  const numbers = seriesQuantities(order);
  if (numbers[0] !== null || numbers.slice(1).some((q) => q === null)) return null;
  return `“${order[0]}” has no number in its name, so the order starts with it, as the base the numbered groups build on. Move it if it is not.`;
}

/**
 * The conditions in order when they may form a dose or time series (`trendOrder`): three or more, at most
 * one (a base material, or the control) without a number, the rest numbered apart in one kind of unit
 * ("4 h", "1 day"; never "4 h" beside "10 nM"; a clone or batch number is no dose: `quantitiesIn`).
 * Null otherwise. It is a suggestion: the user checks the order.
 */
export function orderedSeries(groups: readonly string[], control: string | null): string[] | null {
  const numbered = seriesQuantities(groups).filter((q): q is Quantity => q !== null);
  const values = numbered.map((q) => q.value);
  const unnumbered = groups.length - numbered.length;
  if (groups.length < trendMinGroups() || unnumbered > 1 || numbered.length < trendMinGroups() - 1 || new Set(values).size < values.length) return null;
  // a bare 0 ("t=0" beside "t=30min") is zero in any unit
  return new Set(numbered.filter((q) => !(q.kind === "plain" && q.value === 0)).map((q) => q.kind)).size <= 1 ? trendOrder(groups, control) : null;
}

/**
 * Each step of an ordered series among `names` (a dose or time course, `orderedSeries`): its place and the number of
 * steps, the control not one. Empty when the names form no series. colors.py `board_colors` steps the same names.
 */
export function seriesSteps(names: readonly string[], control: string | null): Map<string, readonly [number, number]> {
  const steps = (orderedSeries(names, control) ?? []).filter((n) => n !== control);
  return new Map(steps.map((n, i) => [n, [i, steps.length] as const]));
}

/** The column whose values a figure's colours name: a kind that labels rows and takes no groups (a lollipop) colours its labels; any other, its groups. */
export function colourColumnOf(cmd: Command, variant: Variant | null, values: SettingValues, columns: readonly string[]): string | null {
  if (!variant || variant.takes.includes("group") || !variant.takes.includes("label")) return groupColumnOf(cmd, values, columns);
  const label = [values.label, variant.defaults.label].find((v): v is string => typeof v === "string" && v !== "");
  return label ?? firstPresent(cmd.column_defaults.label ?? [], columns);
}

/** A setting naming the group the others are compared against ("Compare against"): starts on the run's control, as
    Experiment promises, when the table's groups have it; nothing otherwise. */
export const referenceStart = (cmd: Command, groups: readonly string[], control: string | null): SettingValues =>
  control !== null && groups.includes(control) ? Object.fromEntries(cmd.params.filter((p) => p.kind === "group").map((p) => [p.name, control])) : {};

/** An order setting's start: every group, the control first and the rest in their numbers' order (`trendOrder`). */
export const orderStart = (cmd: Command, groups: readonly string[], control: string | null = null): SettingValues =>
  Object.fromEntries(cmd.params.filter((p) => p.kind === "order").map((p) => [p.name, joinItems(trendOrder(groups, control))]));

/**
 * A figure's --order and --colors from the run its table is of: the table's groups in the
 * run's order, each in its condition colour (`figureCommandColors`), so the PDF matches the
 * screen. Every figure the GUI starts takes them here. Outside a run, or when no group is one
 * of the run's conditions, the colours alone: each group in the board's colour for its name,
 * so the library's own palette never draws a figure the GUI starts. None for another command.
 */
export function runColorsStart(cmd: Command, groups: readonly string[], run: Pick<ParentRun, "order" | "control" | "recolour"> | undefined, paper?: readonly string[], paperRamp: readonly string[] = figureRampStops()): SettingValues {
  const order = run?.order ?? [];
  if (cmd.id !== "figure" || groups.length === 0) return {};
  // a step of an ordered series takes its ramp colour, as on the board (`seriesSteps`)
  const stepColor = (steps: ReadonlyMap<string, readonly [number, number]>, name: string) => {
    const step = steps.get(name);
    return (step && rampHex(paperRamp, step[0], step[1])) || undefined;
  };
  if (!run || !groups.some((g) => order.includes(g))) {
    const own = conditionSeries(groups);
    const steps = seriesSteps(groups, null);
    return { colors: figureCommandColors(groups.map((name, i) => ({ name, series: own[i]!, color: stepColor(steps, name) })), paper).colors };
  }
  const names = groupOrder(groups, order);
  const series = conditionSeries(names, run.control, order);
  const steps = seriesSteps(order, run.control);
  const colorOf = (name: string) => (run.recolour && name === run.control ? run.recolour : stepColor(steps, name));
  return figureCommandColors(
    names.map((name, i) => ({ name, series: series[i]!, color: colorOf(name) })),
    paper,
  );
}

/** The role column of a run's per-sample tables: its extra fields, and the samples its tests count. */
const ROLE_COLUMN = { column: "role", extra: ROLE.aux, counted: ROLE.primary } as const;

/**
 * `values` with "Measures" left unticked sent as every measure the list offers: never the table's other numeric columns
 * (an empty note or count-method column), which the command would analyse too (r13 walk-3 R13-2).
 */
export function listedMeasures(params: readonly Param[], values: SettingValues, table: TableContext | undefined): SettingValues {
  const p = params.find((x) => x.name === "metrics" && x.kind === "metrics");
  const ticked = values.metrics;
  if (!p || !table || (Array.isArray(ticked) && ticked.length > 0)) return values;
  return { ...values, metrics: columnOptions(p, table, values) };
}

/** The measures a form's values choose: its metrics (a figure's metric), and Agreement's two methods. */
const chosenMeasures = (values: SettingValues): string[] =>
  [...(Array.isArray(values.metrics) ? values.metrics : []), ...(Array.isArray(values.metric) ? values.metric : []), values.method_a, values.method_b].filter(
    (m): m is string => typeof m === "string" && m !== "",
  );

/**
 * A figure of measures drawn as the board draws them: the mean as the bar, a share in %,
 * the measure's name and unit as the value axis (the groups' axis is named when it is run,
 * `groupAxis`). Nothing for another command; only the mean for a figure with no measure chosen yet.
 */
export function figureLook(cmd: Command, values: SettingValues, tool: AnalysisId | null = null): SettingValues {
  const measures = Array.isArray(values.metric) ? values.metric.filter((m): m is string => typeof m === "string") : [];
  if (cmd.id !== "figure") return {};
  if (measures.length === 0) return { center: "mean" }; // the mean from the start, as drawn, never "Median" until a measure is ticked (r15 quant walk)
  const infos = measures.map((m) => metricInfo(m, tool));
  return { center: "mean", percent: infos.every((i) => i.format === "percent"), ylabel: infos.length === 1 ? axisTitle(infos[0]!) : "" };
}

/**
 * Every column's name as the dialog shows it, in its pickers, its text and a figure's axis: `labels` (the measures and
 * the run's own columns in words), else the table's own name with its first letter capital and underscores as spaces
 * ("formulation" → "Formulation", "gel_type" → "Gel type"), the rest of its case kept ("pH", "DAPI area").
 */
export function shownLabels(columns: readonly string[], labels: Record<string, string>): Record<string, string> {
  const plain = (c: string) => {
    const spaced = c.replace(/_+/g, " ").trim() || c;
    // a name whose second letter is a capital ("pH", "mRNA level") is spelt as it is
    return /^\p{Ll}\p{Lu}/u.test(spaced) ? spaced : upperFirst(spaced);
  };
  return Object.fromEntries(columns.map((c) => [c, labels[c] ?? plain(c)]));
}

/**
 * A figure's values as it is run: the groups' axis, left empty, titled with the group column as the dialog names it
 * (`labels`: "Formulation", a run's "Condition"), never a fixed word; a title the user typed stays. Any other
 * command's values as given.
 */
export function groupAxis(cmd: Pick<Command, "id">, values: SettingValues, labels: Record<string, string>): SettingValues {
  if (cmd.id !== "figure" || typeof values.group !== "string" || (typeof values.xlabel === "string" && values.xlabel.trim())) return values;
  return { ...values, xlabel: labels[values.group] ?? values.group };
}

const filterList = (v: unknown): string[] => (Array.isArray(v) ? v.filter((f): f is string => typeof f === "string") : []);

/**
 * A row filter's start, as the run's own tests count rows: a table with extra fields keeps
 * only the counted samples, and a chosen measure with a validity column only its accepted
 * values (`validityFilters`, e.g. no λ from a rejected fit).
 */
export function rowFilterStart(cmd: Command, table: Table, values: SettingValues = {}): SettingValues {
  const filter = cmd.params.find((p) => p.kind === "filters");
  if (!filter) return {};
  const i = table.columns.indexOf(ROLE_COLUMN.column);
  const role = i >= 0 && table.rows.some((r) => r[i] === ROLE_COLUMN.extra) ? [`${ROLE_COLUMN.column}=${ROLE_COLUMN.counted}`] : [];
  const perMeasure = cmd.params.find((p) => p.kind === "measure_filters");
  const measures = chosenMeasures(values);
  const own = perMeasure ? measureValidityFilters(measures, table.columns) : [];
  const where = [...role, ...(perMeasure ? [] : validityFilters(measures, table.columns))];
  return { ...(where.length && { [filter.name]: where }), ...(perMeasure && own.length && { [perMeasure.name]: own }) };
}

/** `filter`'s list in `after`, its `old` automatic entries swapped for `now`, the user's own kept. */
function swapFilters(after: SettingValues, name: string, old: string[], now: string[]): SettingValues {
  if (old.join() === now.join()) return after;
  const kept = filterList(after[name]).filter((f) => !old.includes(f));
  return { ...after, [name]: [...kept, ...now.filter((f) => !kept.includes(f))] };
}

/** A form's values after a change (`before` to `after`): the validity filters follow the measures chosen (each measure's own when the
    command filters per measure), and every other filter stays. */
export function followMeasures(cmd: Command, table: Table, before: SettingValues, after: SettingValues, tool: AnalysisId | null = null): SettingValues {
  const filter = cmd.params.find((p) => p.kind === "filters");
  const perMeasure = cmd.params.find((p) => p.kind === "measure_filters");
  if (JSON.stringify(before.metric) !== JSON.stringify(after.metric)) after = { ...after, ...figureLook(cmd, after, tool) };
  if (perMeasure) return swapFilters(after, perMeasure.name, measureValidityFilters(chosenMeasures(before), table.columns), measureValidityFilters(chosenMeasures(after), table.columns));
  if (!filter) return after;
  return swapFilters(after, filter.name, validityFilters(chosenMeasures(before), table.columns), validityFilters(chosenMeasures(after), table.columns));
}

/** What a form's validity filters leave out, a sentence per measure, for the dialog to say so. */
export function rejectedOut(values: SettingValues): string[] {
  const where = Object.values(values).flatMap(filterList);
  return chosenMeasures(values).flatMap((m) => {
    const { info } = columnMetric(m);
    if (!info.validWhen) return [];
    const why = `Rows where ${inProse(info.label)} has ${info.missingWhy ?? "no value"} are left out`;
    if (where.includes(`${m}:${info.validWhen}=1`)) return [`${why} of its tests, as in the run's own; the other measures keep them.`];
    return where.includes(`${info.validWhen}=1`) ? [`${why}, as in the run's own tests.`] : [];
  });
}

/** A filter "column=value" or "column!=value" as its parts. */
const FILTER = /^([^!=]+)(!?=)(.*)$/;

/** Whether a table cell equals a filter's value as the command compares them (1 is "1", true is "True"). */
const sameValue = (cell: unknown, value: string) =>
  String(cell) === value || (typeof cell === "number" && value.trim() !== "" && cell === Number(value)) || (typeof cell === "boolean" && (cell ? ["1", "True", "true"] : ["0", "False", "false"]).includes(value));

/** Whether a row passes every filter of `where` (filters on a column the table lacks pass). */
function passes(table: Table, row: readonly unknown[], where: readonly string[]): boolean {
  return where.every((f) => {
    const m = FILTER.exec(f);
    const i = m ? table.columns.indexOf(m[1]!.trim()) : -1;
    if (!m || i < 0) return true;
    return sameValue(row[i], m[3]!.trim()) === (m[2] === "=");
  });
}

const isValue = (v: unknown) => v !== null && v !== undefined && v !== "" && !(typeof v === "number" && !Number.isFinite(v));

/**
 * The groups of the form's group column that its row filters and measures leave with no
 * value (a time point where no λ fit was accepted): a trend or test cannot use them, and
 * their rejected values are never averaged instead. In the table's order.
 */
export function emptyGroups(table: Table, values: SettingValues): string[] {
  const gi = typeof values.group === "string" ? table.columns.indexOf(values.group) : -1;
  if (gi < 0) return [];
  const where = Object.values(values).flatMap(filterList).filter((f) => FILTER.test(f));
  const measures = chosenMeasures(values).map((m) => table.columns.indexOf(m)).filter((i) => i >= 0);
  const kept = table.rows.filter((r) => passes(table, r, where) && (!measures.length || measures.some((i) => isValue(r[i]))));
  const left = new Set(kept.map((r) => String(r[gi])));
  return distinct(table, gi).filter((g) => !left.has(g));
}

/** A form's values with `groups` taken out of its order. */
export function withoutGroups(values: SettingValues, groups: readonly string[]): SettingValues {
  if (typeof values.order !== "string" || !groups.length) return values;
  return { ...values, order: joinItems(splitItems(values.order).filter((g) => !groups.includes(g))) };
}

const andList = (xs: readonly string[]) => (xs.length < 2 ? (xs[0] ?? "") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);

/**
 * What the dialog says about the groups left out (`emptyGroups`): which, and why, in one
 * sentence; and, for a trend left with fewer than three groups (`left`), why it cannot run.
 */
export function emptyGroupsNote(empty: readonly string[], values: SettingValues, left: number): { note: string | null; problem: string | null } {
  const trend = trendOnly(values);
  const problem = trend && left < trendMinGroups() ? `A trend needs ${trendMinGroups()} or more groups with values; only ${left} ${left === 1 ? "is" : "are"} left. Compare them on the board instead.` : null;
  if (!empty.length) return { note: null, problem };
  const measure = chosenMeasures(values)[0];
  const info = measure ? columnMetric(measure).info : null;
  const why = info ? `${info.missingWhy ?? "no value"} of ${inProse(info.label)}` : "no rows";
  const one = empty.length === 1;
  return { note: `${andList(empty)} ${one ? "has" : "have"} ${why} and ${one ? "is" : "are"} left out of the ${trend ? "trend" : "tests"}.`, problem };
}

/**
 * The warning for a measure whose missing values are right-censored, not absent (λ longer than
 * the stack): the groups with such samples, which the tests and trend leave out so those groups'
 * values are biased low. Null when no chosen measure is censored in the table's primary rows.
 */
export function censoredNote(table: Table, values: SettingValues): string | null {
  const gi = typeof values.group === "string" ? table.columns.indexOf(values.group) : -1;
  const hit = censoredRows(table, chosenMeasures(values));
  const rows = hit.flatMap((h) => h.rows);
  if (!rows.length) return null;
  const groups = gi < 0 ? [] : [...new Set(rows.map((r) => String(r[gi])))];
  const label = inProse(columnMetric(hit[0]!.m).info.label);
  const where = groups.length ? ` (${andList(groups)})` : "";
  return `In ${rows.length} ${rows.length === 1 ? "sample" : "samples"}${where} the ${label} lies beyond the depths sampled: right-censored, not missing. Left out here, they bias their groups low, so a test or trend of it is not reliable; the AUC is not censored.`;
}

/**
 * The values a trend starts from, without the measures the dialog would call unreliable: a measure with
 * right-censored samples (λ beyond the stack) is never ticked for the user; they can still tick it, and are told why.
 * Compare groups (`command` "stats", not its trend alone) starts without a full depth over stacks of different depths
 * (`compareDefaults`), as the run tests it (r14 walk-6 N2). Any other form's values as given.
 */
export function trendGiven(table: Table | null, given: SettingValues = {}, command?: string): SettingValues {
  if (!table || !Array.isArray(given.metrics)) return given;
  const asked = given.metrics.filter((m): m is string => typeof m === "string");
  // every measure censored: kept as asked (no measure ticked would test every column), and the note says why
  if (trendOnly(given)) return { ...given, metrics: trendDefaults(asked, table) };
  return comparesPairs(command, given) ? { ...given, metrics: compareDefaults(asked, table) } : given;
}

/** Whether a form compares pairs of groups: Compare groups, not its trend alone. */
const comparesPairs = (command: string | undefined, values: SettingValues) => command === "stats" && !trendOnly(values);

/** Why `trendLeftOut` leaves measures unticked, said of `one` or several. */
const LEFT_OUT_WHY: Record<LeftOut["why"], (one: boolean) => string> = {
  censored: (one) => `some samples lie beyond the depths sampled, so a trend of ${one ? "it" : "them"} is not reliable`,
  depths: () => "the stacks reach different depths, so full-depth values do not compare between samples",
  copy: (one) => `${one ? "its values are" : "their values are"} the same as another measure's in every sample, which would count one test twice`,
};

/** Why a Compare of a full depth over stacks of different depths tests only some pairs: the run's same-depth rule. */
const DEPTH_PAIRS = "the stacks reach different depths, so full-depth values are compared only between conditions whose stacks reach one depth";

/**
 * What the dialog says of the measures `trendGiven` left unticked, a sentence per reason, and, in Compare groups (`command`
 * "stats"), of a full depth over stacks of different depths left ticked (the only measure asked); null when neither.
 */
export function untickedNote(given: SettingValues = {}, start: SettingValues = {}, table: Table | null = null, command?: string): string | null {
  const asked = Array.isArray(given.metrics) ? given.metrics.map(String) : [];
  const ticked = Array.isArray(start.metrics) ? start.metrics.map(String) : [];
  const left = asked.filter((m) => !ticked.includes(m));
  const pairs = comparesPairs(command, given);
  const why = new Map(trendLeftOut(asked, table).map((l) => [l.m, l.why]));
  const kept = pairs ? ticked.filter((m) => why.get(m) === "depths") : [];
  if (!left.length && !kept.length) return null;
  const reasons = [...new Set(left.map((m) => why.get(m) ?? "censored"))];
  // each with its window ("normalised AUC, full depth"), never the measure alone beside its other windows ticked (r13 corr L2)
  const label = (m: string) => inProse(metricInfo(m).label);
  const sentences = reasons.map((r) => {
    const names = andList(left.filter((m) => (why.get(m) ?? "censored") === r).map(label));
    const one = !names.includes(" and ");
    if (pairs && r === "depths") return `${upperFirst(names)} ${one ? "is" : "are"} not ticked: ${DEPTH_PAIRS}. Tick ${one ? "it" : "them"} to test those pairs.`;
    return `${upperFirst(names)} ${one ? "is" : "are"} not ticked: ${LEFT_OUT_WHY[r](one)}. Tick ${one ? "it" : "them"} to test anyway.`;
  });
  const also = kept.length ? [`${upperFirst(andList(kept.map(label)))}: ${DEPTH_PAIRS}; the other pairs are listed as not tested.`] : [];
  return [...sentences, ...also].join(" ");
}

/** A form's first values: the catalog defaults, column settings preset to the column the command would use, an order to the table's groups, then `starts` (e.g. `rowFilterStart`) and what the caller gives. */
export function initialValues(cmd: Command, variant: Variant | null, columns: readonly string[], given: SettingValues = {}, groups: readonly string[] = [], starts: SettingValues = {}): SettingValues {
  const params = formParams(cmd, variant);
  const values = defaultValues(params);
  for (const p of params) if (p.kind === "column") values[p.name] = columnStart(cmd, variant, p.name, columns);
  // a choice the command leaves to the figure kind (a bar across each group: its median) shows the kind's own value, never
  // "None" for a setting the figure always draws with one
  for (const p of params) {
    const own = variant?.defaults[p.name];
    if (p.kind === "choice" && (values[p.name] === null || values[p.name] === "") && typeof own === "string" && (p.choices ?? []).includes(own)) values[p.name] = own;
  }
  return { ...values, ...orderStart(cmd, groups), ...starts, ...given };
}

/** The distinct non-empty values of column `i`, as text, in order of first appearance. */
export function distinct(table: Table, i: number): string[] {
  const out: string[] = [];
  if (i >= 0)
    for (const r of table.rows) {
      const v = r[i];
      if (v !== null && v !== undefined && v !== "" && !out.includes(String(v))) out.push(String(v));
    }
  return out;
}

/**
 * What a table offers the column settings: its columns, its numeric ones, the groups of
 * `groupColumn`, and the values a row filter can keep. Filters take text columns only:
 * the command compares values as pandas writes them, which a number or yes/no read back
 * from the table may not match (1.0 is "1.0" there, true is "True").
 */
export function tableContext(table: Table, groupColumn: string | null): TableContext & { groupable: string[] } {
  const typed = typeColumns(table);
  const groups = distinct(table, groupColumn === null ? -1 : table.columns.indexOf(groupColumn));
  const text = typed.filter((c) => c.type === "text").map((c) => c.name);
  const values = Object.fromEntries(text.map((c) => [c, distinct(table, table.columns.indexOf(c))]).filter(([, vs]) => vs!.length > 0));
  // a measure has a number: a column empty in every row (a text note no stack needed, a method not used, a count
  // not made when every stack was counted whole) is none, unless the dictionary says why a measure it knows may have
  // no value (λ with no accepted fit is still λ, and says so)
  const finite = (c: { index: number }) => table.rows.filter((r) => typeof r[c.index] === "number" && Number.isFinite(r[c.index])).length;
  const measured = (c: { index: number; name: string }) => finite(c) >= MIN_MEASURED || (isKnownMeasure(c.name) && (finite(c) > 0 || !!columnMetric(c.name).info.missingWhy));
  const numbers = typed.filter((c) => c.type === "number");
  const levels = (c: { index: number }) => distinct(table, c.index).length;
  // a measure the dictionary knows never groups; else a grouping has levels shared by several rows (a dose of 0.5 % is one),
  // and a column with a value for nearly every row measures
  const continuous = numbers.filter((c) => isMeasureAnywhere(c.name) || levels(c) > Math.max(MAX_LEVELS, table.rows.length / 2)).map((c) => c.name);
  // a column naming each row apart ("stack_index", "sample_id"), or numbering the rows 0, 1, 2… or 1, 2, 3… (a count never does)
  const counting = (c: { index: number }) => [0, 1].some((from) => table.rows.length > 2 && table.rows.every((r, i) => r[c.index] === i + from));
  // and a text column naming every row apart (a stack or sample name), never the groups (one sample per condition)
  const named = (c: { index: number; name: string; type: string }) => c.type === "text" && c.name !== groupColumn && table.rows.length > 2 && levels(c) === table.rows.length;
  const ids = typed.filter((c) => ID_COLUMN.test(c.name) || (c.integer && counting(c)) || named(c)).map((c) => c.name);
  // a check of the image or the fit (signal-to-noise, crowding, a fit's R²) is no measure of the sample: never offered to test
  const sampleMeasure = (c: { name: string }) => !columnMetric(c.name).info.check && !twinShownInstead(c.name, table.columns);
  return { columns: table.columns, numeric: numbers.filter(measured).filter(sampleMeasure).map((c) => c.name), groups, values, continuous, ids, groupable: groupingColumns(table, groupColumn) };
}

/** The fewest values a measure has to be offered for a test. */
const MIN_MEASURED = 2;
/** The most levels a column of whole numbers (a day, a batch) has to be offered as groups. */
const MAX_NUMBER_LEVELS = 12;
/** Columns of a run's tables that say something about each sample in words, never a group: a channel's note, why a count was not
    made, and the record of each sample's file and how it was imaged (its file, size, voxel size, channel; r14 walk-4), and
    whether a row is a sample or an extra field (`role`), which a row filter keeps, never a group (r14 walk-1 L-19). */
const SAMPLE_NOTE = /^(channel_note|count_reason_.+|regime_reason|file|path|shape|voxel_size_um|voxel_size_source|channel_used|auto_crop_box|role)$/;

/**
 * The columns that can name each sample's group ("Groups come from", "Also within each", a second factor): a text
 * column with two or more values (however many conditions), or whole numbers with 2–12 levels each shared by
 * several samples (a day, a batch); never a measure (a count of nuclei differs sample to sample), a per-sample note
 * or reason, a column naming every row apart (a stack each), or a column with no value. The group column chosen
 * always stays.
 */
export function groupingColumns(table: Table, groupColumn: string | null = null): string[] {
  return typeColumns(table)
    .filter((c) => {
      if (c.name === groupColumn) return true;
      if (SAMPLE_NOTE.test(c.name) || isKnownMeasure(c.name)) return false;
      const values = table.rows.map((r) => r[c.index]).filter(isValue).map(String);
      const levels = new Set(values).size;
      if (levels < 2 || (values.length > 2 && levels === values.length)) return false;
      if (c.type === "text") return true;
      const shared = [...new Set(values)].every((v) => values.indexOf(v) !== values.lastIndexOf(v));
      return c.type === "number" && c.integer && levels <= MAX_NUMBER_LEVELS && shared;
    })
    .map((c) => c.name);
}

/** Levels a numeric column may always have and still group samples (a day, a dose); more only in a long table. */
const MAX_LEVELS = 12;
/** A column named as each row's own number or name. */
const ID_COLUMN = /(^|[_\s-])(id|index|idx)$/i;

/** The group column a form's values name, or the one the command falls back on. */
export const groupColumnOf = (cmd: Command, values: SettingValues, columns: readonly string[]): string | null =>
  typeof values.group === "string" && values.group ? values.group : firstPresent(cmd.column_defaults.group ?? [], columns);

/** The column settings a figure kind cannot draw without that name no column of the table, as what to do. */
export function missingColumns(params: readonly Param[], values: SettingValues, variant: Variant | null, columns: readonly string[]): string[] {
  const shown = new Map(params.map((p) => [p.name, p]));
  return (variant?.required ?? []).flatMap((name) => {
    const p = shown.get(name);
    const chosen = values[name];
    if (p && Array.isArray(chosen)) {
      if (!chosen.length) return [`Choose ${inProse(p.label)}.`];
      return chosen.filter((c) => !columns.includes(String(c))).map((c) => `Choose ${inProse(p.label)}: this table has no column “${String(c)}”.`);
    }
    const column = chosen || variant?.defaults[name];
    if (!p || (typeof column === "string" && columns.includes(column))) return [];
    return [column ? `Choose ${inProse(p.label)}: this table has no column “${String(column)}”.` : `Choose ${inProse(p.label)}.`];
  });
}

/** The columns of the first table that the second has too, in the first's order. */
export const sharedColumns = (first: readonly string[], second: readonly string[]): string[] => first.filter((c) => second.includes(c));

/** The column that most likely names each sample in both tables, to match rows on; none when no such column is shared. */
export function joinKeys(shared: readonly string[]): string[] {
  const key = firstPresent(["stack", "sample", "file", "label", "name"], shared);
  return key ? [key] : [];
}

/** A table as a sentence names it: "the per stack table" for a run's table (`files`: `fileLabels`), else its file name. */
export function tableName(path: string, files: FileLabels = {}): string {
  const name = basename(path);
  const words = fileLabel(name, files);
  return words === name ? name : `the ${words.toLowerCase()} table`;
}

/** Whether a form's row filters leave a run's extra fields out (`rowFilterStart`), for the dialog to say so. */
export const leavesExtraOut = (values: SettingValues): boolean => Object.values(values).some((v) => Array.isArray(v) && v.includes(`${ROLE_COLUMN.column}=${ROLE_COLUMN.counted}`));

/** Whether a stats form runs the trend alone. */
const trendOnly = (values: SettingValues) => Array.isArray(values.analyses) && values.analyses.length === 1 && values.analyses[0] === "trend";

/** What a trend run is, wherever its kind is named: the trend tool's one name (`TOOLS`), as the table action and the dialog say it. */
const TREND_KIND = TOOLS.trend.name;

/** The settings a form shows: a trend's dialog never shows the Tests it runs (the trend alone), which it was opened to run. */
export const formFields = (params: readonly Param[], values: SettingValues): Param[] => params.filter((p) => !(p.name === "analyses" && trendOnly(values)));

/** A side run's kind in words: a Compare groups run of the trend alone (its record's `analyses`) is a trend; any other by `label`, the catalog's title. */
export function sideRunKind(kind: string, config: Record<string, unknown> | null | undefined, label: (kind: string) => string): string {
  return kind === "stats" && trendOnly(config ?? {}) ? TREND_KIND : label(kind);
}

/** A command's dialog heading: a Compare groups set to the trend alone is titled as the action it runs (the trend tool's name), not as Compare groups. */
export function commandHeading(cmd: Pick<Command, "id" | "title" | "summary">, values: SettingValues): { title: string; summary: string } {
  if (cmd.id === "stats" && trendOnly(values)) {
    return { title: TREND_KIND, summary: "Spearman's ρ and the Jonckheere–Terpstra test along the conditions' order." };
  }
  return { title: cmd.title, summary: cmd.summary };
}

/** What a run asks, in a few words: Agreement's two methods; one measure, with a trend's order from end to end. Null when it names no single question. */
function question(cmd: Pick<Command, "id">, values: SettingValues, labels: Record<string, string>): string | null {
  // as the form names a column: its label, else the metric dictionary's words, as the Measures list shows it
  const name = (c: unknown) => (typeof c === "string" ? (labels[c] ?? metricInfo(c).label) : "");
  if (cmd.id === "agreement") return values.method_a && values.method_b ? `${name(values.method_a)} and ${name(values.method_b)}` : null;
  const metrics = Array.isArray(values.metrics) ? values.metrics : [];
  const order = typeof values.order === "string" ? splitItems(values.order) : [];
  const series = trendOnly(values) && order.length >= 2 ? ` across ${order[0]} → ${order[order.length - 1]}` : null;
  // a trend in several measures at once (the board's "Test a trend in all 4 measures") is named by its count and series
  if (metrics.length > 1 && series) return `${metrics.length} measures${series}`;
  // none ticked tests every measure: named by its series too, as any other trend, never by the table's file
  if (metrics.length === 0 && series) return `every measure${series}`;
  if (metrics.length !== 1) return null;
  return `${name(metrics[0])}${series ?? ""}`;
}

/**
 * A run's name in Jobs and Results: what it did, and what it asked ("Trend: Structures per mm³
 * across Gel A → Gel B 1.5%", "Agree with another measure: A and B"), else to what table (a run's
 * by its name in words: "Per stack", from `files`; a run of this app by `inputName`, its own name). `labels` names the columns as the form does.
 */
export function jobLabel(cmd: Pick<Command, "id" | "title">, input: string, variant: Pick<Variant, "label"> | null = null, values: SettingValues = {}, labels: Record<string, string> = {}, inputName?: string, files: FileLabels = {}): string {
  const what = inputName ?? fileLabel(basename(input), files);
  if (cmd.id === "validate") return `${cmd.title}: ${what}`;
  const ranked = cmd.id === "agreement" && Array.isArray(values.also) ? values.also.length : 0;
  if (ranked > 0 && typeof values.method_b === "string") return `Methods ranked against ${labels[values.method_b] ?? metricInfo(values.method_b).label} (${ranked + 1} methods)`;
  const head = cmd.id === "stats" && trendOnly(values) ? "Trend" : variant ? `${cmd.title} (${variant.label})` : cmd.title;
  return `${head}: ${question(cmd, values, labels) ?? what}`;
}
