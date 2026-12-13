import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Button, Dialog, Field, Notice, Segmented, Select, Switch, Tooltip } from "@/components";
import { useAnalyses, useCommandCatalog, useTable } from "@/api/hooks";
import type { Variant } from "@/api/types";
import { CommandDialog } from "@/features/commands/CommandDialog";
import { VariantPicker } from "@/features/commands/VariantPicker";
import { savePdf, savePng, saveSvg } from "@/lib/chartExport";
import { useCopy } from "@/lib/useCopy";
import type { MetricSpec } from "../summaryModel";
import type { Pair } from "./compare";
import { axisTitle } from "@/lib/metrics";
import { EXPORT_DPI, figureCaption, FIGURE_WIDTHS, figureSize, foldOn, kindApplies, MM_PER_INCH, PT_PER_INCH, startWidth, widerFigure, type FigureOptions } from "./figure";
import { parentRunOf } from "./runFacts";
import { useWidth } from "../hooks";
import { JournalDots, namesCut } from "./JournalDots";
import { boardColours, type Board } from "./useBoard";
import { conditionFigureColors } from "@/lib/color";
import { qText, runTest, strongestFirst } from "./words";
import { TOOLS } from "./tools";
import { inRun, useRunSaveName } from "../runSaveName";
import s from "./FigureSheet.module.css";

const pairKey = (p: Pair | null) => (p ? `${p.a}\u0000${p.b}` : "");
/**
 * Save the figure as drawn. Its caption is copied with its own button: a second download right after the first is
 * dropped by some browsers, so a caption "saved beside it" could silently never arrive (r7 #27).
 */
async function exportFigure(svg: SVGSVGElement, title: string, format: FigureOptions["format"], size: ReturnType<typeof figureSize>): Promise<void> {
  // every format at the printed size: the SVG in millimetres, the PNG with its 600 dpi written in
  if (format === "svg") await saveSvg(svg, title, (size.ptScale * MM_PER_INCH) / PT_PER_INCH);
  else if (format === "pdf") await savePdf(svg, title, size.ptScale);
  else await savePng(svg, title, size.pngScale, EXPORT_DPI);
}

/** The paper's padding around the figure, each side (--space-3). */
const PAPER_PAD = 12;

/** How much the preview of a figure `w` px wide shrinks to fit a board `room` px wide (1: it fits; never enlarged). */
export const previewZoom = (w: number, room: number) => (room > 0 ? Math.min(1, room / (w + 2 * PAPER_PAD)) : 1);

/**
 * Its child drawn at `scale` by a transform (which every engine lays out alike, unlike
 * `zoom`), in a box of the scaled size so the sheet flows around the smaller preview.
 */
function Scaled({ scale, children }: { scale: number; children: ReactNode }) {
  const [inner, setInner] = useState<HTMLDivElement | null>(null);
  const [box, setBox] = useState<{ w: number; h: number } | null>(null);
  useLayoutEffect(() => {
    if (!inner) return;
    const measure = () => setBox({ w: inner.offsetWidth, h: inner.offsetHeight });
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(inner);
    return () => observer.disconnect();
  }, [inner]);
  return (
    <div style={box ? { width: box.w * scale, height: box.h * scale } : undefined}>
      <div ref={setInner} className={s.scaled} style={{ transform: `scale(${scale})` }}>
        {children}
      </div>
    </div>
  );
}

/** The figure command's kinds the sheet draws itself, live, as the kind its preview draws. */
const DRAWN: Record<string, FigureOptions["kind"]> = { strip: "dots", box: "box" };
/** The settings the sheet gives the figure command: the run's group column and this measure. */
const GIVEN = ["group", "metric"];
/** The kinds before the catalog is read: the two the sheet draws. */
const DRAWN_KINDS: Variant[] = [
  { id: "strip", label: "Dot plot", help: "", takes: [], defaults: {}, required: [] },
  { id: "box", label: "Box plot", help: "", takes: [], defaults: {}, required: [] },
];

/** Make a figure: every kind in one sheet. A dot or box plot is drawn live at its real proportions and saved as it
    looks (PNG, SVG or PDF), its caption one copy away; the other kinds are set up here and drawn by the figure command.
    One dialog throughout: each kind draws its own buttons into the sheet's footer. */
export function FigureSheet({ board, metric, onClose, onShowTests }: { board: Board; metric: MetricSpec; onClose: () => void; onShowTests: (() => void) | null }) {
  // the kinds this run's table can be drawn as: the two drawn here, and any other whose columns it has
  const columns = useTable(board.perSamplePath).data?.columns ?? [];
  const catalog = useCommandCatalog().data?.find((c) => c.id === "figure")?.variants ?? DRAWN_KINDS;
  const kinds = catalog.filter((v) => DRAWN[v.id] || kindApplies(v, columns, GIVEN));
  // the kinds this table cannot be drawn as (a forest plot needs estimates with intervals): named, with where they are drawn
  const elsewhere = catalog.filter((v) => !kinds.includes(v) && (v.required ?? []).includes("value"));
  const [kind, setKind] = useState("strip");
  const [slot, setSlot] = useState<HTMLDivElement | null>(null);
  const drawn = DRAWN[kind];
  const variant = kinds.find((v) => v.id === kind);
  return (
    <Dialog sheet title={TOOLS.figure.name} subtitle={`from ${metric.label}`} onClose={onClose} footer={<div ref={setSlot} className={s.slot} />}>
      <VariantPicker variants={kinds} value={kind} onChange={setKind} />
      {elsewhere.length > 0 && <OtherKinds kinds={elsewhere} onShow={onShowTests && (() => (onClose(), onShowTests()))} />}
      {drawn ? (
        <DrawnFigure board={board} metric={metric} kind={drawn} footer={slot} />
      ) : (
        <>
          <p className={s.kindNote}>{variant?.help ? `${variant.help} ` : ""}Drawn by the figure command as PNG, SVG and PDF; it opens with the run’s figures.</p>
          <CommandDialog
            key={kind}
            command="figure"
            variant={kind}
            input={board.perSamplePath}
            run={parentRunOf(board.run)}
            given={{ group: board.spec.groupColumn, metric: [metric.column] }}
            onClose={onClose}
            embed={{ footer: slot, run: "Make figure" }}
          />
        </>
      )}
    </Dialog>
  );
}

/**
 * The kinds a per-sample table cannot be drawn as (a forest plot or a heatmap draws a table of effect sizes): one
 * line naming them, with a link that opens the board's Tests view, where every test's effect size is charted; a run
 * with no tests points to Tables instead.
 */
function OtherKinds({ kinds, onShow }: { kinds: Variant[]; onShow: (() => void) | null }) {
  const names = kinds.map((k) => k.label);
  const listed = names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
  return (
    // the link alone (aes T4 #4): which kinds it leads to is its tooltip, never a sentence on the sheet
    <p className={s.kindNote}>
      {onShow ? (
        <button type="button" className={s.link} title={`${listed}: charts of the run’s effect sizes`} onClick={onShow}>
          Effect-size charts →
        </button>
      ) : (
        <span title={`${listed} draw a table of effect sizes`}>Effect-size charts: open a test’s table in Tables and use Chart.</span>
      )}
    </p>
  );
}

/** A dot or box plot, drawn live as it will be saved; its format and Export in the sheet's `footer`. */
function DrawnFigure({ board, metric: measured, kind, footer }: { board: Board; metric: MetricSpec; kind: FigureOptions["kind"]; footer: HTMLElement | null }) {
  const tests = board.testsOf(measured.column);
  // the run's analysis, so the caption names a secondary family as Methods does
  const analysis = useAnalyses().data?.find((a) => a.id === board.tool);
  // an ordered series in the paper ramp's steps, as the run's own figures draw it
  const raw = boardColours(board.groupsOf(measured.column), board.order, board.control, null, conditionFigureColors);
  // many conditions start wider, so their names fit under their columns; no gridlines, as a journal prints
  const [chosen, setO] = useState<Omit<FigureOptions, "kind">>({ width: startWidth(raw.length), pt: 7, dots: true, values: true, counts: true, pair: null, grid: false, fold: false, format: "png" });
  const o: FigureOptions = { ...chosen, kind };
  // as fold change: every value over the control's mean (the first condition's without one); the tests are the run's, unchanged
  const folded = o.fold ? foldOn(measured, raw, board.control) : null;
  const metric = folded?.metric ?? measured;
  const groups = folded?.groups ?? raw;
  const [error, setError] = useState<string | null>(null);
  const art = useRef<HTMLDivElement>(null);
  const [artboard, room] = useWidth<HTMLDivElement>();
  const set: SetOption = (k, v) => setO((x) => ({ ...x, [k]: v }));
  const size = figureSize(o);
  const marked = o.pair ? runTest(tests, o.pair.a, o.pair.b) : null;
  // a wider figure is offered only when the chart, laid out as it is drawn at this width, cuts a name short
  const drawnAt = (width: FigureOptions["width"]) => {
    const at = figureSize({ ...o, width });
    return { metric, groups, control: board.control, width: at.w, height: at.h, pair: o.pair, bracket: marked ? qText(marked.q) : null, options: o, figure: { axisTitle: axisTitle(metric), fontPx: at.fontPx, grid: o.grid } };
  };
  const wider = widerFigure(o, (width) => namesCut(drawnAt(width)));
  const title = `${metric.label} figure`;
  // named after the run too, as its tables are, so two runs' figures never collide (r14 desktop L12)
  const file = inRun(useRunSaveName(), metric.label);

  const save = () => {
    const svg = art.current?.querySelector<SVGSVGElement>("svg[role='img']");
    if (!svg) return setError("Nothing to export yet.");
    setError(null);
    exportFigure(svg, file, o.format, size).catch((e: unknown) =>
      setError(`Could not export: ${e instanceof Error ? e.message : String(e)}.`),
    );
  };

  return (
    <>
      <div ref={artboard} className={s.artboard} data-artboard="">
        {/* the figure keeps its real proportions; the preview shrinks to the sheet so no column is cut off */}
        <Scaled scale={previewZoom(size.w, room)}>
          <div ref={art} className={s.paper} aria-label={title}>
            <JournalDots {...drawnAt(o.width)} />
          </div>
        </Scaled>
      </div>
      {wider && <CrowdedNotice label={wider.label} onWiden={() => set("width", wider.width)} />}
      {error && <Notice tone="error">{error}</Notice>}
      <FigureOptionsForm o={o} set={set} tests={tests} order={raw.map((g) => g.name)} />
      {footer && createPortal(<FigureFooter format={o.format} onFormat={(v) => set("format", v)} onSave={save} tested={!!marked} caption={figureCaption(metric, groups, marked, board.familyOf(metric.column), o, analysis)} />, footer)}
    </>
  );
}

/** Set one of the figure's options (its kind is the sheet's). */
type SetOption = <K extends Exclude<keyof FigureOptions, "kind">>(k: K, v: FigureOptions[K]) => void;

/** The sheet's footer: the format (a 600 dpi image, or vector SVG or PDF at the printed size) and the export. */
function FigureFooter({ format, onFormat, onSave, tested, caption }: { format: FigureOptions["format"]; onFormat: (v: FigureOptions["format"]) => void; onSave: () => void; tested: boolean; caption: string }) {
  const { copy, label } = useCopy();
  return (
    <>
      <Segmented
        label="Format"
        value={format}
        onChange={onFormat}
        options={[
          { value: "png", label: "PNG", title: "An image at 600 dpi" },
          { value: "svg", label: "SVG", title: "Vector, for editing in Illustrator or Inkscape" },
          // the screen font cannot be embedded (a system font the page has no file of): the PDF sets its text in the standard
          // PDF fonts, Helvetica and Symbol, as the figure is set (--fig-font), and says so (r12 paper L7)
          { value: "pdf", label: "PDF", title: "Vector, at the printed size; its text in Helvetica, a standard PDF font every reader has, so not embedded; where a journal asks for embedded fonts, export PNG" },
        ]}
      />
      <Tooltip content={tested ? "The sample counts and the marked pair's test, as a figure legend" : "The sample counts, as a figure legend; mark a pair to add its test"}>
        <Button onClick={() => void copy(caption.trim())}>{label("Copy caption")}</Button>
      </Tooltip>
      <Tooltip content={`The figure as ${format.toUpperCase()}, at the printed size`}>
        <Button variant="primary" onClick={onSave}>
          Export figure
        </Button>
      </Tooltip>
    </>
  );
}

/** The figure cuts some names short at this width: the wider figure where they fit, one click away. */
function CrowdedNotice({ label, onWiden }: { label: string; onWiden: () => void }) {
  return (
    <Notice tone="warn" title="Some names are cut short at this width">
      Their full names are in each name’s tooltip, not in the saved figure.{" "}
      <Button variant="quiet" size="sm" onClick={onWiden}>
        Use {label}
      </Button>
    </Notice>
  );
}

interface FormProps {
  o: FigureOptions;
  set: SetOption;
  tests: ReturnType<Board["testsOf"]>;
  /** The conditions in the board's order. */
  order: readonly string[];
}

/** The pairs in the conditions' order (the board's and the table's), each by its earlier condition, then its later (r13 paper N15). */
export function pairsInOrder<T extends { a: string; b: string }>(tests: readonly T[], order: readonly string[]): T[] {
  const at = (name: string) => (order.includes(name) ? order.indexOf(name) : order.length);
  const span = (t: T) => [Math.min(at(t.a), at(t.b)), Math.max(at(t.a), at(t.b))] as const;
  return [...tests].sort((x, y) => span(x)[0] - span(y)[0] || span(x)[1] - span(y)[1]);
}

/** The figure's options: size, text and the pair marked on the left; what it draws on the right. */
function FigureOptionsForm({ o, set, tests, order }: FormProps) {
  const pairs = pairsInOrder(strongestFirst(tests), order);
  return (
    <div className={s.options}>
      <div className={s.column}>
        <Field label="Width">
          <Select quiet value={o.width} onChange={(e) => set("width", e.target.value as FigureOptions["width"])} aria-label="Width">
            {Object.entries(FIGURE_WIDTHS).map(([k, w]) => (
              <option key={k} value={k}>
                {w.label}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Text">
          <Select quiet value={o.pt} onChange={(e) => set("pt", Number(e.target.value))} aria-label="Text">
            {[6, 7, 8, 9].map((pt) => (
              <option key={pt} value={pt}>
                {pt} pt
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Pair marked">
          <Select quiet value={pairKey(o.pair)} onChange={(e) => set("pair", pairs.map((t) => ({ a: t.a, b: t.b })).find((p) => pairKey(p) === e.target.value) ?? null)} aria-label="Pair marked">
            <option value="">None</option>
            {pairs.map((t) => (
              <option key={pairKey(t)} value={pairKey(t)}>
                {t.a} with {t.b}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      <div className={s.column}>
        <Switch label="Every sample as a dot" showLabel checked={o.dots} onChange={(v) => set("dots", v)} />
        <Switch label="Mean values written" showLabel checked={o.values} onChange={(v) => set("values", v)} />
        <Switch label="Sample counts under names" showLabel checked={o.counts} onChange={(v) => set("counts", v)} />
        <Switch label="Gridlines" showLabel checked={o.grid} onChange={(v) => set("grid", v)} />
        <Switch label="As fold change" showLabel checked={o.fold} onChange={(v) => set("fold", v)} />
      </div>
    </div>
  );
}
