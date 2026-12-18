import { useCallback, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import clsx from "clsx";
import { ChevronRight, Columns3, Download } from "lucide-react";
import { ICON } from "@/components/icon";
import { api } from "@/api/client";
import { SaveLink } from "@/lib/host/SaveLink";
import { SAVE_VERB } from "@/lib/download";
import { useAnalyses, useTable } from "@/api/hooks";
import type { Analysis, AnalysisId, RunFile, Scalar, Table } from "@/api/types";
import { Button, EmptyState, Notice, Segmented, Select, Skeleton, usePopoverDismissal, usePopoverPosition } from "@/components";
import { commandTarget, conditionRows, liftedColumns, correctionsByFamily, measureRows, numeratorFirst, orientTable, sortRows, typeColumns, type Column, type Sort, cellColumn, cellUnit, shortCorrection, shortFamily, meanDecimals } from "./tableModel";
import { cellText, emptyColumns, fileLabel, quietColumns, shownScale, tableDecimals } from "./columnNames";
import { TableChart } from "./TableChart";
import { AnalyseMenu } from "./AnalyseMenu";
import { fileNamed } from "./summaryModel";
import { useFileLabels, useSummarySpec } from "./hooks";
import s from "./TablesTab.module.css";
import { PLACEHOLDER } from "./chartMargins";
import { exportName, useRunSaveName } from "./runSaveName";
import { dirname, MISSING, unitAfter, stopped } from "@/lib/format";
import { columnLabel } from "@/lib/columnLabel";
import type { ParentRun } from "@/features/commands/commandModel";
import { MIN_COL_W, TableHead, widthStyle } from "./TableHead";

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
  const byFamily = useMemo(() => correctionsByFamily(columns, data?.rows ?? []), [columns, data]);
  const hidden = useMemo(() => chosenHidden ?? hiddenAtFirst(columns, data?.rows ?? [], lifted), [chosenHidden, columns, lifted, data]);
  const visible = columns.filter((c) => !hidden.has(c.index));
  const said = lifted.filter((c) => hidden.has(c.index)).map((c) => (c.name === "correction" && byFamily ? perFamily(byFamily, columns, tool) : cellText(data?.rows[0]?.[c.index], c, tool, undefined, (name) => data?.rows[0]?.[data.columns.indexOf(name)])));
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
            {stopped(table.error.message)} Download it and open it in a spreadsheet to check the file.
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
const noRowsText = (columns: readonly { name: string }[]) =>
  columns.some((c) => TEST_COLUMNS.has(c.name)) ? "This run saved no tests between conditions: the table has its columns and no rows." : "The table has a header but no rows.";

/** Each family's correction in one line: "Main: Benjamini–Hochberg across 7 measures; Switched on: Benjamini–Hochberg across 2 measures". */
function perFamily(byFamily: ReadonlyMap<Scalar, Scalar>, columns: readonly Column[], tool: AnalysisId | null): string {
  const [correction, family] = ["correction", "family"].map((name) => columns.find((c) => c.name === name)!);
  return [...byFamily].map(([fam, cor]) => `${shortFamily(cellText(fam, family!, tool))}: ${cellText(cor, correction!, tool)}`).join("; ");
}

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
  `${swapped}${of > swapped ? ` of ${of.toLocaleString("en-US")}` : ""} ${swapped === 1 && of === 1 ? "row reads" : "rows read"} as on the board, with the control or the earlier condition second. ${SAVE_VERB} CSV keeps the file's own order.`;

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

/** Each column's width as dragged, by column name, so a width outlives hiding or sorting; a new file starts at natural widths. */
function useColumnWidths(): [ReadonlyMap<string, number>, (name: string, w: number | null) => void] {
  const [widths, setWidths] = useState<ReadonlyMap<string, number>>(new Map());
  const resize = (name: string, w: number | null) =>
    setWidths((m) => {
      const next = new Map(m);
      if (w === null) next.delete(name);
      else next.set(name, Math.max(MIN_COL_W, Math.round(w)));
      return next;
    });
  return [widths, resize];
}

/** How far the chevron at the right edge scrolls, as a share of the visible width: a page, less a column to keep one's bearings. */
const PAGE_ACROSS = 0.8;

/** The chevron at a table's right edge while columns lie beyond it: a page across to them. */
function ScrollRight({ box }: { box: HTMLDivElement | null }) {
  const go = () => box?.scrollBy({ left: box.clientWidth * PAGE_ACROSS, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  return (
    <button type="button" className={s.scrollRight} aria-label="Scroll right to more columns" title="More columns to the right" onClick={go}>
      <ChevronRight {...ICON} aria-hidden="true" />
    </button>
  );
}

/** The scroll box's right edge fades while columns lie beyond it, so a table cut at the window reads as one that scrolls (r13 aes A7). */
function useMoreRight(): [(el: HTMLDivElement | null) => void, boolean, () => void, HTMLDivElement | null] {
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
  return [setEl, more, check, el];
}

/** A column grouped in thousands as a whole when any of its values reaches 10,000, so "7,123" sits beside "12,426" (ld L-m). */
const grouped = (text: string) => text.replace(/^(−?)(\d)(\d{3})(?=$|\.|\s)/, "$1$2,$3");

/** The sortable table of the first `shown` rows, with a button for more. Each column's right edge drags to resize it, as in Numbers. */
function TableGrid({ file, tool, analysis, visible, rows, shown, sort, onSort, onShowMore, columns, describedBy }: GridProps) {
  const [widths, resize] = useColumnWidths();
  const metricAt = columns.find((c) => c.name === "metric" && c.type === "text")?.index ?? null;
  const [scrollRef, moreRight, checkMore, scroller] = useMoreRight();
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
  return (
    // the right edge says more columns lie beyond it twice: it fades, and a chevron over the header scrolls on to them (design r3 R3-20)
    <div className={s.gridWrap}>
      {moreRight && <ScrollRight box={scroller} />}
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
    </div>
  );
}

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
