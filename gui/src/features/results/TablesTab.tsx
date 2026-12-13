import { useCallback, useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode, type RefObject } from "react";
import clsx from "clsx";
import { ArrowDown, ArrowUp, Columns3, Download } from "lucide-react";
import { ICON, ICON_SM_STRONG } from "@/components/icon";
import { api } from "@/api/client";
import { SaveLink } from "@/lib/host/SaveLink";
import { SAVE_VERB } from "@/lib/download";
import { isMac } from "@/lib/shortcuts";
import { useAnalyses, useTable } from "@/api/hooks";
import type { Analysis, AnalysisId, RunFile, Scalar, Table } from "@/api/types";
import { Button, EmptyState, Notice, Segmented, Select, Skeleton, usePopoverDismissal, usePopoverPosition } from "@/components";
import { commandTarget, conditionRows, liftedColumns, measureRows, nextSort, numeratorFirst, orientTable, sortRows, typeColumns, type Column, type Sort } from "./tableModel";
import { cellText, emptyColumns, fileLabel, quietColumns, shownScale, tableDecimals } from "./columnNames";
import { TableChart } from "./TableChart";
import { AnalyseMenu } from "./AnalyseMenu";
import { fileNamed } from "./summaryModel";
import { useFileLabels, useSummarySpec } from "./hooks";
import { metricInfo } from "@/lib/metrics";
import s from "./TablesTab.module.css";
import { PLACEHOLDER } from "./chartMargins";
import { exportName, useRunSaveName } from "./runSaveName";
import { dirname, sigFigureDecimals, MISSING, unitAfter } from "@/lib/format";
import { columnLabel } from "@/lib/columnLabel";
import type { ParentRun } from "@/features/commands/commandModel";

const PAGE = 300;
/** A comparisons table's U as the table gives it (`orientTable`): the smaller of the pair's two, never the file's U of its first condition. */
const SMALLER_U = "U (smaller of the two)";
/** The most tables the toolbar shows side by side as segments; more are chosen from a pop-up button. */
const TABLE_SEGMENTS = 4;

/** Every CSV of the run: pick one, sort, choose columns, chart it, download. */
/** `run`: the run these tables are of, for the side runs the Analyse menu starts. */
/** `measures`: the board's measures in its order (strongest first), which a table of tests lists its rows in. */
export function TablesTab({ files, tool = null, run, measures = [] }: { files: RunFile[]; tool?: AnalysisId | null; run?: ParentRun; measures?: readonly string[] }) {
  const [chosen, setChosen] = useState<string | null>(null);
  // A table of test results (contrasts.csv) cannot be compared again: the commands then run on the per-sample table.
  const spec = useSummarySpec(tool);
  const perSample = spec ? (fileNamed(files, spec.perSample)?.path ?? null) : null;
  // a run with tests opens on them, the table a reader of a run looks for first, never its longest (r10 cells U-j)
  const tests = spec?.comparisons ? (fileNamed(files, spec.comparisons) ?? null) : null;
  const file = files.find((f) => f.path === chosen) ?? tests ?? files[0] ?? null;
  if (!file) return <EmptyState title="No tables">This run wrote no CSV files.</EmptyState>;
  const picker = <TablePicker files={files} chosen={file} onChoose={setChosen} tool={tool} />;
  return <DataTable key={file.path} file={file} tool={tool} perSample={perSample} run={run} picker={picker} measures={measures} />;
}

/**
 * Whether the segments, `natural` px wide, fit the room the picker's box `box` has: measured as
 * the window (or its zoom) changes. Until measured (or where nothing is laid out) they fit.
 */
function useSegmentsFit(box: RefObject<HTMLElement | null>, on: boolean): [boolean, (el: HTMLElement | null) => void] {
  const [room, setRoom] = useState<number | null>(null);
  const [natural, setNatural] = useState<number | null>(null);
  useLayoutEffect(() => {
    const el = box.current;
    if (!on || !el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => setRoom(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, [box, on]);
  // the segments' own width, taken while they are shown; kept once the pop-up takes their place
  const measure = useCallback((el: HTMLElement | null) => {
    if (el && el.scrollWidth > 0) setNatural(el.scrollWidth);
  }, []);
  return [room === null || natural === null || natural <= room, measure];
}

/** The tables a run wrote, chosen in the toolbar as Numbers chooses a sheet: a segmented control while
    they fit in one (2–4, and the toolbar's width at any zoom), a pop-up button past that, the open
    table's name alone when there is one. */
function TablePicker({ files, chosen, onChoose, tool }: { files: RunFile[]; chosen: RunFile; onChoose: (path: string) => void; tool: AnalysisId | null }) {
  const box = useRef<HTMLSpanElement>(null);
  const few = files.length > 1 && files.length <= TABLE_SEGMENTS;
  const [fits, measure] = useSegmentsFit(box, few);
  const labels = useFileLabels(tool);
  if (files.length === 1)
    return (
      <span className={s.name} title={chosen.name}>
        {fileLabel(chosen.name, labels)}
      </span>
    );
  if (few && fits)
    return (
      <span ref={box} className={s.picker}>
        <span ref={measure} className={s.segments}>
          <Segmented size="sm" label="Tables" value={chosen.path} onChange={onChoose} options={files.map((f) => ({ value: f.path, label: fileLabel(f.name, labels), title: f.name }))} />
        </span>
      </span>
    );
  return (
    <span ref={box} className={s.picker}>
      <TableSelect files={files} chosen={chosen} onChoose={onChoose} tool={tool} />
    </span>
  );
}

function TableSelect({ files, chosen, onChoose, tool }: { files: RunFile[]; chosen: RunFile; onChoose: (path: string) => void; tool: AnalysisId | null }) {
  const labels = useFileLabels(tool);
  return (
    <Select quiet aria-label="Tables" className={s.tableSelect} value={chosen.path} onChange={(e) => onChoose(e.target.value)}>
      {files.map((f) => (
        <option key={f.path} value={f.path}>
          {fileLabel(f.name, labels)}
        </option>
      ))}
    </Select>
  );
}

function DataTable({ file, tool, perSample, run, picker, measures }: { file: RunFile; tool: AnalysisId | null; perSample: string | null; run?: ParentRun; picker: ReactNode; measures: readonly string[] }) {
  const table = useTable(file.path);
  const analysis = useAnalyses().data?.find((a) => a.id === tool);
  const [sort, setSort] = useState<Sort | null>(null);
  // until the user chooses, columns with no value at all (or nothing to say, `quietColumns`) start hidden, and so do the method columns
  // the caption says once
  const [chosenHidden, setHidden] = useState<Set<number> | null>(null);
  const [shown, setShown] = useState(PAGE);
  const [charting, setCharting] = useState(false);
  // the chart's region named as the table chooser names the file, never by its path (r13 a11y L4)
  const fileName = fileLabel(file.name, useFileLabels());
  // tests between conditions read treated against control, as on the board; the file keeps its own order
  const oriented = useMemo(() => (table.data ? orientTable(table.data, run?.order ?? [], run?.control ?? null) : null), [table.data, run?.order, run?.control]);
  const data = oriented?.table;
  // a comparisons table read so gives each U as the smaller of the pair's two, which its heading says (r15 walk-6 N7)
  const columns = useMemo(() => (data ? numeratorFirst(typeColumns(data)).map((c) => (data !== table.data && /^[Uu]$/.test(c.name) ? { ...c, label: SMALLER_U } : c)) : []), [data, table.data]);
  // until the user sorts, the measures in the board's order (strongest first) and the conditions in the run's order (natural past it), as the board lists them
  const rows = useMemo(() => (data ? sortRows(measureRows(data, conditionRows(data, run?.order ?? []), measures), sort) : []), [data, sort, run?.order, measures]);
  const lifted = useMemo(() => liftedColumns(columns, data?.rows ?? []), [columns, data]);
  const hidden = useMemo(() => chosenHidden ?? hiddenAtFirst(columns, data?.rows ?? [], lifted), [chosenHidden, columns, lifted, data]);
  const visible = columns.filter((c) => !hidden.has(c.index));
  const said = lifted.filter((c) => hidden.has(c.index)).map((c) => cellText(data?.rows[0]?.[c.index], c, tool, undefined, (name) => data?.rows[0]?.[data.columns.indexOf(name)]));
  const methodId = useId();

  return (
    <div className={s.main}>
      <TableToolbar picker={picker} file={file} tool={tool} perSample={perSample} run={run} data={table.data} columns={columns} hidden={hidden} onHide={setHidden} charting={charting} onChart={setCharting} />
      {data && columns.length > 0 && <TableCaption id={methodId} said={said} rows={data.rows.length} columns={columns.length} swapped={oriented?.swapped ?? 0} />}
      {charting && data && (
        <div className={s.chart} role="region" aria-label={`Chart of ${fileName}`}>
          <TableChart table={data} tool={tool} conditions={run} />
        </div>
      )}
      {table.isPending ? (
        <div className={s.skeleton}>
          {Array.from({ length: 8 }, (_, i) => (
            <Skeleton key={i} height={PLACEHOLDER.tableRow} />
          ))}
        </div>
      ) : table.isError ? (
        <div className={s.notice}>
          <Notice tone="error" title={`${file.name} could not be read`}>
            {table.error.message}. Download it and open it in a spreadsheet to check the file.
          </Notice>
        </div>
      ) : columns.length === 0 ? (
        <EmptyState title="This table is empty">The file has no header row.</EmptyState>
      ) : (
        <TableGrid
          file={file}
          tool={tool}
          analysis={analysis}
          visible={visible}
          rows={rows}
          shown={shown}
          sort={sort}
          onSort={setSort}
          onShowMore={() => setShown((n) => n + PAGE * 3)}
          columns={columns}
          describedBy={said.length ? methodId : undefined}
        />
      )}
    </div>
  );
}

/** The columns of a table of tests (a p or q value): one with no rows is a run that saved no tests. */
const TEST_COLUMNS = new Set(["p", "q", "p_value", "q_value"]);

/** What a table with no rows says: a table of tests with none in it, in words, as the board says it (r14 walk-1 N-5). */
export const noRowsText = (columns: readonly { name: string }[]) =>
  columns.some((c) => TEST_COLUMNS.has(c.name)) ? "This run saved no tests between conditions: the table has its columns and no rows." : "The table has a header but no rows.";

/** The columns hidden until the user chooses: empty, quiet and lifted ones; none in a table with no rows, which shows every
    column it has, never "Columns 0 of 14" (r14 walk-1 N-5). */
function hiddenAtFirst(columns: readonly Column[], rows: readonly Scalar[][], lifted: readonly Column[]): Set<number> {
  if (rows.length === 0) return new Set();
  return new Set([...emptyColumns(columns, rows), ...quietColumns(columns, rows), ...lifted.map((c) => c.index)]);
}

/** A number column is written with thousands grouped (12,345) once any of its values reaches this. */
const GROUP_THOUSANDS_FROM = 10_000;

/** Under a test table whose pairs read the other way round from its file (the control second, as on the board): said once,
    of how many rows (walk-4 N15, r14 walk-2 L-g). */
export const orientedNote = (swapped: number, of = swapped) =>
  `${swapped}${of > swapped ? ` of ${of.toLocaleString("en-US")}` : ""} ${swapped === 1 && of === 1 ? "row reads" : "rows read"} as the board does (the control or the earlier condition second); ${SAVE_VERB.toLowerCase()} CSV keeps the file's own order.`;

/** One line above the table: the parameters every row shares (wrapping, never cut: a11y L5), then the table's shape. */
function TableCaption({ id, said, rows, columns, swapped }: { id: string; said: string[]; rows: number; columns: number; swapped: number }) {
  const method = said.join(" · ");
  return (
    <>
      <TableLine id={id} method={method} rows={rows} columns={columns} />
      {swapped > 0 && <p className={s.oriented}>{orientedNote(swapped, rows)}</p>}
    </>
  );
}

function TableLine({ id, method, rows, columns }: { id: string; method: string; rows: number; columns: number }) {
  return (
    <p className={s.caption}>
      <span id={id} className={s.method}>
        {method}
      </span>
      <span className={s.dims}>
        {rows.toLocaleString("en-US")} {rows === 1 ? "row" : "rows"} · {columns} columns
      </span>
    </p>
  );
}

interface ToolbarProps {
  /** The control choosing among the run's tables. */
  picker: ReactNode;
  file: RunFile;
  tool: AnalysisId | null;
  run?: ParentRun;
  /** The run's per-sample table: what the commands run on when the open table is not one to compare. */
  perSample: string | null;
  data: Table | undefined;
  columns: Column[];
  hidden: Set<number>;
  onHide: (hidden: Set<number>) => void;
  charting: boolean;
  onChart: (on: boolean) => void;
}

/** One row: the choice of table, then the Analyse menu, the column picker and the download link. */
function TableToolbar({ picker, file, tool, perSample, run, data, columns, hidden, onHide, charting, onChart }: ToolbarProps) {
  const label = fileLabel(file.name, useFileLabels());
  const runName = useRunSaveName(run?.path ?? dirname(file.path));
  return (
    <div className={s.toolbar} role="group" aria-label="Table">
      <div className={s.what}>{picker}</div>
      {data && <AnalyseMenu file={file} table={data} run={run} target={commandTarget(file, data, perSample)} charting={charting} onChart={onChart} />}
      {data && <ColumnPicker columns={columns.map((c) => ({ ...c, label: c.label ?? columnLabel(c.name, tool) }))} hidden={hidden} onChange={onHide} />}
      <SaveLink className={s.download} href={api.rawUrl(file.path, true)} filename={exportName(runName, label, file.name)}>
        <Download {...ICON} aria-hidden="true" />
        {SAVE_VERB} CSV
      </SaveLink>
    </div>
  );
}

interface GridProps {
  tool: AnalysisId | null;
  file: RunFile;
  visible: Column[];
  rows: Scalar[][];
  shown: number;
  sort: Sort | null;
  onSort: (sort: Sort | null) => void;
  onShowMore: () => void;
  /** Every column, shown or not: a long table's `metric` (which measure each row is of), and the other cells of a row a cell reads (a fit's R² beside "Fit accepted"). */
  columns: Column[];
  /** The method line, by id: the table's description (a11y L5). */
  describedBy?: string;
  /** The run's analysis, once loaded: a family column names its secondary measure as Methods does (`familyText`). */
  analysis?: Analysis;
}

/** The narrowest a column is dragged to (px): its heading's first letters and the sort arrow still show. */
const MIN_COL_W = 48;
/** The widest a column is resized to (px). */
const MAX_COL_W = 1200;
/** One arrow-key press on a column's edge (px), the 8-pt grid's step. */
const COL_STEP = 8;

/** The width a column was given by dragging its edge, applied to its heading and every cell; none: its own width. */
const widthStyle = (w: number | undefined): CSSProperties | undefined => (w === undefined ? undefined : { width: w, minWidth: w, maxWidth: w });

/** A long table's statistic columns (a condition summary's mean and SEM, a test's medians): each row's value is of the
    measure its `metric` cell names, so its scale, decimals and unit are that measure's, never one for the column (walk-4 N1). */
const ROW_MEASURE_STAT = /^(mean|sem|sd|std|median|min|max|iqr)(_[ab])?$/;

/** The measure whose value a cell holds: its own column's, or in a long table the row's `metric` (`ROW_MEASURE_STAT`). */
export function cellColumn(c: Column, row: readonly Scalar[], metricAt: number | null): Column {
  const metric = metricAt === null ? null : row[metricAt];
  return typeof metric === "string" && metric && c.type === "number" && ROW_MEASURE_STAT.test(c.name) ? { ...c, name: metric, integer: false } : c;
}

/** The unit a long table's statistic cell carries, since its heading ("Mean") cannot: "%", "µm"; "" for any other cell. */
export function cellUnit(c: Column, at: Column, tool: AnalysisId | null): string {
  if (at === c) return "";
  const info = metricInfo(at.name, tool);
  return info.format === "percent" ? "%" : info.format === "fold" ? "×" : (info.unit ?? "");
}

/** A correction cell short enough for its column ("BH, 3 tests", "None, single test"), its words in full on hover (aes A7, r13 aes A7). */
export function shortCorrection(text: string): string {
  const bh = /^Benjamini–Hochberg(?: FDR)?(?: across (\d+) (\w+))?/.exec(text);
  if (bh) return bh[1] ? `BH, ${bh[1]} ${bh[2]}` : "BH";
  if (/^none \(single test/i.test(text)) return "None, single test";
  return /^none\b/i.test(text) ? "None" : text;
}

/** A correction family cell in a word ("Main", "Switched on"), its words in full on hover (r13 aes A7). */
export const shortFamily = (text: string) => text.replace(/\s*\(.*\)$/, "");

/** The scroll box's right edge fades while columns lie beyond it, so a table cut at the window reads as one that scrolls (r13 aes A7). */
function useMoreRight(): [(el: HTMLDivElement | null) => void, boolean, () => void] {
  const [el, setEl] = useState<HTMLDivElement | null>(null);
  const [more, setMore] = useState(false);
  const check = useCallback(() => {
    if (el) setMore(el.scrollLeft + el.clientWidth < el.scrollWidth - 1);
  }, [el]);
  useLayoutEffect(() => {
    if (!el) return;
    check();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(check);
    ro.observe(el);
    if (el.firstElementChild) ro.observe(el.firstElementChild);
    return () => ro.disconnect();
  }, [el, check]);
  return [setEl, more, check];
}

/**
 * A condition summary's mean and the statistics beside it (its SEM, SD, median…) at the decimals of the row's mean as the
 * board writes it, three figures ("6.38 % · 1.21 %", "34.8 % · 1.1 %"): never a spread finer than its mean, nor a mean
 * other than the board's (r14 walk-3 R14-6). A long table's `mean`, `sem`… or a wide one's `<measure>_mean`, `_sem`…;
 * undefined for any other cell, or a mean of 0 or too small or large for fixed decimals. `scale`: the shown scale (100 for %).
 */
export function meanDecimals(c: Column, row: readonly Scalar[], indexOf: ReadonlyMap<string, number>, scale: number): number | undefined {
  // a unit after the statistic too ("lambda_sem_um" beside "lambda_mean_um": r15 walk-6 R15-6)
  const wide = /^(.+)_(mean|sem|sd|std|median|min|max)(_um)?$/.exec(c.name);
  const meanAt = indexOf.get(/^(mean|sem|sd|std|median|min|max)$/.test(c.name) ? "mean" : wide ? `${wide[1]}_mean${wide[3] ?? ""}` : "");
  const mean = meanAt === undefined ? null : row[meanAt];
  const a = typeof mean === "number" ? Math.abs(mean * scale) : 0;
  return a >= 1e-3 && a < 1e7 ? sigFigureDecimals(a) : undefined;
}

/** A column grouped in thousands as a whole when any of its values reaches 10,000, so "7,123" sits beside "12,426" (ld L-m). */
const grouped = (text: string) => text.replace(/^(−?)(\d)(\d{3})(?=$|\.|\s)/, "$1$2,$3");

/** The sortable table of the first `shown` rows, with a button for more. Each column's right edge drags to resize it, as in Numbers. */
function TableGrid({ file, tool, analysis, visible, rows, shown, sort, onSort, onShowMore, columns, describedBy }: GridProps) {
  // by column name, so a width outlives hiding or sorting; a new file starts at natural widths
  const [widths, setWidths] = useState<ReadonlyMap<string, number>>(new Map());
  const metricAt = columns.find((c) => c.name === "metric" && c.type === "text")?.index ?? null;
  const [scrollRef, moreRight, checkMore] = useMoreRight();
  const indexOf = useMemo(() => new Map(columns.map((c) => [c.name, c.index])), [columns]);
  // named as the table chooser names it (a11y L5)
  const label = fileLabel(file.name, useFileLabels(tool));
  // each column of measured values at one number of decimals, its largest value's, so a column reads as one; in a long
  // table each measure's rows of a statistic column apart (its own scale and size)
  const decimals = useMemo(() => {
    const numbers = visible.filter((c) => c.type === "number" && !c.integer);
    const values = new Map<string, { at: Column; vs: number[] }>();
    for (const c of numbers)
      for (const r of rows) {
        const at = cellColumn(c, r, metricAt);
        const v = r[c.index];
        if (typeof v === "number") values.set(`${c.index}|${at.name}`, { at, vs: [...(values.get(`${c.index}|${at.name}`)?.vs ?? []), v * shownScale(at, tool)] });
      }
    return new Map([...values].map(([k, { at, vs }]) => [k, tableDecimals(vs, at, tool)]));
  }, [visible, rows, tool, metricAt]);
  const thousands = useMemo(() => new Set(visible.filter((c) => c.type === "number" && rows.some((r) => typeof r[c.index] === "number" && Math.abs(r[c.index] as number) >= GROUP_THOUSANDS_FROM)).map((c) => c.index)), [visible, rows]);
  const resize = (name: string, w: number | null) =>
    setWidths((m) => {
      const next = new Map(m);
      if (w === null) next.delete(name);
      else next.set(name, Math.max(MIN_COL_W, Math.round(w)));
      return next;
    });
  return (
    <div ref={scrollRef} className={clsx(s.scroll, moreRight && s.moreRight)} tabIndex={0} role="region" aria-label={`${label} table`} onScroll={checkMore}>
      <table className={s.table} aria-label={label} aria-describedby={describedBy}>
        <TableHead visible={visible} tool={tool} sort={sort} onSort={onSort} widths={widths} onResize={resize} />
        <tbody>
          {rows.slice(0, shown).map((row, i) => (
            <tr key={i}>
              {visible.map((c) => {
                const at = cellColumn(c, row, metricAt);
                const unit = cellUnit(c, at, tool);
                const cell = (name: string) => (indexOf.has(name) ? row[indexOf.get(name)!] : undefined);
                const raw = cellText(row[c.index], at, tool, meanDecimals(c, row, indexOf, shownScale(at, tool)) ?? decimals.get(`${c.index}|${at.name}`), cell, analysis);
                const both = thousands.has(c.index) ? grouped(raw) : raw;
                const text = unit ? unitAfter(both, unit) : c.name === "correction" ? shortCorrection(both) : c.name === "family" ? shortFamily(both) : both;
                return (
                  <td key={c.index} style={widthStyle(widths.get(c.name))} className={clsx(c.type === "number" && s.num, text === MISSING && s.missing)} title={titleOf(row[c.index], text) ?? (c.type === "text" ? both : undefined)}>
                    {text}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      {rows.length === 0 && <p className={s.noRows}>{noRowsText(visible)}</p>}
      {rows.length > shown && (
        <div className={s.more}>
          <Button variant="secondary" size="sm" onClick={onShowMore}>
            Show more rows ({(rows.length - shown).toLocaleString("en-US")} not shown)
          </Button>
        </div>
      )}
    </div>
  );
}

interface HeadProps {
  visible: Column[];
  tool: AnalysisId | null;
  sort: Sort | null;
  onSort: (sort: Sort | null) => void;
  widths: ReadonlyMap<string, number>;
  /** A column's new width in px; null: back to its own width. */
  onResize: (name: string, width: number | null) => void;
}

function TableHead({ visible, tool, sort, onSort, widths, onResize }: HeadProps) {
  return (
    <thead>
      <tr>
        {visible.map((c) => {
          const on = sort?.column === c.index;
          return (
            <th
              key={c.index}
              scope="col"
              // named by its words alone: its resize edge's name ("Width of …") is not part of the heading's
              aria-label={c.label ?? columnLabel(c.name, tool)}
              style={widthStyle(widths.get(c.name))}
              className={clsx(s.headCell, c.type === "number" && s.num)}
              aria-sort={on ? (sort!.dir === "asc" ? "ascending" : "descending") : "none"}
            >
              {/* one tab stop per column: the heading sorts on Enter and resizes with Option (Alt) and the arrows; the edge is the pointer's */}
              <SortButton c={c} tool={tool} on={on} sort={sort} onSort={onSort} onResize={(w) => onResize(c.name, w)} width={widths.get(c.name)} />
              <ResizeEdge width={widths.get(c.name)} onResize={(w) => onResize(c.name, w)} />
            </th>
          );
        })}
      </tr>
    </thead>
  );
}

/** A column's width now: as resized, else as drawn (its heading cell's). */
const widthOf = (width: number | undefined, inCell: Element | null) => width ?? inCell?.closest("th")?.getBoundingClientRect().width ?? MIN_COL_W;

/** The width ← / → with Option (Alt) step a column to, Home with it back to its own (null); undefined for any other key. */
function keyedWidth(e: ReactKeyboardEvent, now: number): number | null | undefined {
  if (!e.altKey || e.metaKey || e.ctrlKey) return undefined;
  const step = e.key === "ArrowRight" ? COL_STEP : e.key === "ArrowLeft" ? -COL_STEP : 0;
  if (step) return Math.min(MAX_COL_W, Math.max(MIN_COL_W, now + step));
  return e.key === "Home" ? null : undefined;
}

/**
 * A column's right edge, for the pointer: drag it to make the column wider or narrower,
 * double-click it for the column's own width again. The keyboard resizes from the heading.
 */
function ResizeEdge({ width, onResize }: { width: number | undefined; onResize: (w: number | null) => void }) {
  const ref = useRef<HTMLSpanElement>(null);
  const current = () => widthOf(width, ref.current);
  const onPointerDown = (e: ReactPointerEvent<HTMLSpanElement>) => {
    e.preventDefault();
    e.stopPropagation();
    const [x0, w0] = [e.clientX, current()];
    const el = e.currentTarget;
    el.setPointerCapture(e.pointerId);
    const move = (m: PointerEvent) => onResize(w0 + m.clientX - x0);
    const up = () => {
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
    };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
  };
  return <span ref={ref} aria-hidden="true" className={s.resize} title="Drag to resize; double-click for the column's own width" onPointerDown={onPointerDown} onDoubleClick={() => onResize(null)} />;
}

interface SortProps {
  c: Column;
  tool: AnalysisId | null;
  on: boolean;
  sort: Sort | null;
  onSort: (sort: Sort | null) => void;
  width: number | undefined;
  onResize: (w: number | null) => void;
}

/** A heading's words, sorting its column (ascending, descending, off) when pressed; with Option (Alt), ← and → narrow or widen it and Home gives it its own width. */
/** How a test table's pairs read (as on Summary: the control or the earlier condition second): said once, as the Cliff's δ header's tooltip. */
export const DELTA_READ = "δ > 0: first condition higher";

/** A column header's tooltip: its name in the file, and for Cliff's δ which way it reads. */
/** What a heading's tooltip adds to the file's own column name: how to read δ, what a sample short of its window is. */
const HEAD_READ: Record<string, string> = {
  cliffs_delta: DELTA_READ,
  n_partial: "samples whose stack ends before the window does, so their area covers only part of it",
};
export const headTitle = (name: string) => (HEAD_READ[name] ? `${name} · ${HEAD_READ[name]}` : name);

function SortButton({ c, tool, on, sort, onSort, width, onResize }: SortProps) {
  const hint = useId();
  const alt = isMac() ? "Option" : "Alt";
  // a width changed from the keyboard is said aloud, as a slider says its value (r10 a11y N7)
  const [said, setSaid] = useState("");
  const onKeyDown = (e: ReactKeyboardEvent<HTMLButtonElement>) => {
    const next = keyedWidth(e, widthOf(width, e.currentTarget));
    if (next === undefined) return;
    e.preventDefault();
    onResize(next);
    setSaid(next === null ? "Own width" : `Width ${Math.max(MIN_COL_W, Math.round(next))} px`);
  };
  return (
    <>
      <button type="button" className={s.sortButton} title={headTitle(c.name)} aria-describedby={hint} onClick={() => onSort(nextSort(sort, c.index))} onKeyDown={onKeyDown}>
        <span className={s.headText}>{c.label ?? columnLabel(c.name, tool)}</span>
        {on && (sort!.dir === "asc" ? <ArrowUp {...ICON_SM_STRONG} aria-hidden="true" /> : <ArrowDown {...ICON_SM_STRONG} aria-hidden="true" />)}
      </button>
      <span id={hint} hidden>
        {alt} with the left and right arrows narrows or widens the column; {alt} with Home gives it its own width.
      </span>
      <span className="visually-hidden" aria-live="polite">
        {said}
      </span>
    </>
  );
}

/** Full precision on hover when the display rounds. */
const titleOf = (v: unknown, text: string) => (typeof v === "number" && String(v) !== text ? String(v) : undefined);

interface ColumnsProps {
  columns: (Column & { label: string })[];
  hidden: Set<number>;
  onChange: (h: Set<number>) => void;
}

function ColumnPicker({ columns, hidden, onChange }: ColumnsProps) {
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLSpanElement>(null);
  const close = useCallback(() => setOpen(false), []);

  return (
    <>
      <span ref={anchor} className={s.columnsAnchor}>
        <Button
          variant="quiet"
          icon={<Columns3 {...ICON} />}
          aria-expanded={open}
          onClick={() => setOpen((o) => !o)}
        >
          {hidden.size ? `Columns ${columns.length - hidden.size} of ${columns.length}` : "Columns"}
        </Button>
      </span>
      {open && <ColumnPanel anchor={anchor} onClose={close} columns={columns} hidden={hidden} onChange={onChange} />}
    </>
  );
}

/** The column picker's open panel: placed under its anchor, dismissed by Escape or a click outside. */
function ColumnPanel({ anchor, onClose, columns, hidden, onChange }: ColumnsProps & { anchor: RefObject<HTMLSpanElement>; onClose: () => void }) {
  const panel = useRef<HTMLDivElement>(null);
  const pos = usePopoverPosition(anchor, panel);
  usePopoverDismissal(panel, anchor, onClose);

  const toggle = (i: number) => {
    const next = new Set(hidden);
    if (next.has(i)) next.delete(i);
    else if (columns.length - next.size > 1) next.add(i); // keep at least one column
    onChange(next);
  };

  return (
    <div ref={panel} className={s.columns} role="dialog" aria-label="Choose columns" style={pos ?? { visibility: "hidden" }}>
      <div className={s.columnsHead}>
        <button type="button" className={s.linkButton} onClick={() => onChange(new Set())} disabled={hidden.size === 0}>
          Show all
        </button>
      </div>
      <ul className={s.columnsList}>
        {columns.map((c) => (
          <li key={c.index}>
            <label className={s.check}>
              <input type="checkbox" checked={!hidden.has(c.index)} onChange={() => toggle(c.index)} />
              <span title={c.name}>{c.label}</span>
            </label>
          </li>
        ))}
      </ul>
    </div>
  );
}
