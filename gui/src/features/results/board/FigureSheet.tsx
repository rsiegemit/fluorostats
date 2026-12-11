import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Button, Dialog, Field, Notice, Segmented, Select, Switch, Tooltip } from "@/components";
import { useCommandCatalog, useTable } from "@/api/hooks";
import type { Variant } from "@/api/types";
import { CommandDialog } from "@/features/commands/CommandDialog";
import { VariantPicker } from "@/features/commands/VariantPicker";
import { chartFileName, savePdf, savePng, saveSvg } from "@/lib/chartExport";
import { downloadBlob } from "@/lib/download";
import type { MetricSpec } from "../summaryModel";
import type { Pair } from "./compare";
import { axisTitle } from "@/lib/metrics";
import { FIGURE_DPI, figureCaption, FIGURE_WIDTHS, figureSize, kindApplies, startWidth, widerFigure, type FigureOptions } from "./figure";
import { parentRunOf } from "./runFacts";
import { useWidth } from "../hooks";
import { JournalDots } from "./JournalDots";
import type { Board } from "./useBoard";
import { qText, runTest, strongestFirst } from "./words";
import { TOOLS } from "./tools";
import s from "./FigureSheet.module.css";

const pairKey = (p: Pair | null) => (p ? `${p.a}\u0000${p.b}` : "");
/** How long the caption waits after the figure: a browser may refuse a second download that follows at once. */
const CAPTION_AFTER_MS = 400;

/** Save the figure as drawn, then its caption beside it a moment later (Safari drops a second download started in the same instant). */
async function exportFigure(svg: SVGSVGElement, title: string, format: FigureOptions["format"], size: ReturnType<typeof figureSize>, caption: string): Promise<void> {
  // every format at the printed size: the SVG in millimetres, the PNG with its 600 dpi written in
  if (format === "svg") await saveSvg(svg, title, (size.ptScale * 25.4) / 72);
  else if (format === "pdf") await savePdf(svg, title, size.ptScale);
  else await savePng(svg, title, size.pngScale, FIGURE_DPI);
  // a moment apart: a browser may refuse a second download that follows at once
  await new Promise((resolve) => window.setTimeout(resolve, CAPTION_AFTER_MS));
  await downloadBlob(new Blob([caption], { type: "text/plain" }), `${chartFileName(title)} caption.txt`);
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
    looks (PNG, SVG or PDF) with a caption beside it; the other kinds are set up here and drawn by the figure command.
    One dialog throughout: each kind draws its own buttons into the sheet's footer. */
export function FigureSheet({ board, metric, onClose }: { board: Board; metric: MetricSpec; onClose: () => void }) {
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
      {elsewhere.length > 0 && <OtherKinds kinds={elsewhere} onClose={onClose} />}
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
 * The kinds a per-sample table cannot be drawn as, said once under the kinds it can: a forest plot or a heatmap
 * draws a table of effect sizes or estimates. Every test's effect size is charted on the board, under the panels.
 */
function OtherKinds({ kinds, onClose }: { kinds: Variant[]; onClose: () => void }) {
  const names = kinds.map((k) => k.label);
  const listed = names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
  const show = () => {
    onClose();
    requestAnimationFrame(() => document.getElementById("tests-title")?.scrollIntoView({ block: "start" }));
  };
  return (
    <p className={s.kindNote}>
      {listed} draw a table of effect sizes or estimates, not this one of samples: open such a table (a test’s results) in Tables and use Chart, or see every
      test’s effect size on the board.{" "}
      <Button variant="quiet" size="sm" onClick={show}>
        Show the effect sizes
      </Button>
    </p>
  );
}

/** A dot or box plot, drawn live as it will be saved; its format and Export in the sheet's `footer`. */
function DrawnFigure({ board, metric, kind, footer }: { board: Board; metric: MetricSpec; kind: FigureOptions["kind"]; footer: HTMLElement | null }) {
  const tests = board.testsOf(metric.column);
  const groups = board.groupsOf(metric.column);
  // many conditions start wider, so their names fit under their columns; no gridlines, as a journal prints
  const [chosen, setO] = useState<Omit<FigureOptions, "kind">>({ width: startWidth(groups.length), pt: 7, dots: true, values: true, counts: true, pair: null, grid: false, format: "png" });
  const o: FigureOptions = { ...chosen, kind };
  const [error, setError] = useState<string | null>(null);
  const art = useRef<HTMLDivElement>(null);
  const [artboard, room] = useWidth<HTMLDivElement>();
  const set: SetOption = (k, v) => setO((x) => ({ ...x, [k]: v }));
  const size = figureSize(o);
  const wider = widerFigure(
    groups.map((g) => g.name),
    o,
  );
  const marked = o.pair ? runTest(tests, o.pair.a, o.pair.b) : null;
  const title = `${metric.label} figure`;

  const save = () => {
    const svg = art.current?.querySelector<SVGSVGElement>("svg[role='img']");
    if (!svg) return setError("Nothing to export yet.");
    setError(null);
    exportFigure(svg, metric.label, o.format, size, figureCaption(metric, groups, marked, board.familyOf(metric.column), o)).catch((e: unknown) =>
      setError(`Could not export: ${e instanceof Error ? e.message : String(e)}.`),
    );
  };

  return (
    <>
      <div ref={artboard} className={s.artboard} data-artboard="">
        {/* the figure keeps its real proportions; the preview shrinks to the sheet so no column is cut off */}
        <Scaled scale={previewZoom(size.w, room)}>
          <div ref={art} className={s.paper} aria-label={title}>
            <JournalDots
              metric={metric}
              groups={groups}
              control={board.control}
              width={size.w}
              height={size.h}
              pair={o.pair}
              bracket={marked ? qText(marked.q) : null}
              options={o}
              figure={{ axisTitle: axisTitle(metric), fontPx: size.fontPx, grid: o.grid }}
            />
          </div>
        </Scaled>
      </div>
      {wider && <CrowdedNotice label={wider.label} onWiden={() => set("width", wider.width)} />}
      {error && <Notice tone="error">{error}</Notice>}
      <FigureOptionsForm o={o} set={set} tests={tests} />
      {footer && createPortal(<FigureFooter format={o.format} onFormat={(v) => set("format", v)} onSave={save} tested={!!marked} />, footer)}
    </>
  );
}

/** Set one of the figure's options (its kind is the sheet's). */
type SetOption = <K extends Exclude<keyof FigureOptions, "kind">>(k: K, v: FigureOptions[K]) => void;

/** The sheet's footer: the format (a 600 dpi image, or vector SVG or PDF at the printed size) and the export. */
function FigureFooter({ format, onFormat, onSave, tested }: { format: FigureOptions["format"]; onFormat: (v: FigureOptions["format"]) => void; onSave: () => void; tested: boolean }) {
  return (
    <>
      <Segmented
        label="Format"
        value={format}
        onChange={onFormat}
        options={[
          { value: "png", label: "PNG", title: "An image at 600 dpi" },
          { value: "svg", label: "SVG", title: "Vector, for editing in Illustrator or Inkscape" },
          { value: "pdf", label: "PDF", title: "Vector, at the printed size" },
        ]}
      />
      <Tooltip content={tested ? "A caption with the sample counts and the marked pair's test is saved beside it" : "A caption with the sample counts is saved beside it; mark a pair to add its test"}>
        <Button variant="primary" onClick={onSave}>
          Export figure
        </Button>
      </Tooltip>
    </>
  );
}

/** The figure's names are angled or cut at this width: the wider figure where they fit, one click away. */
function CrowdedNotice({ label, onWiden }: { label: string; onWiden: () => void }) {
  return (
    <Notice tone="warn" title="The names are crowded at this width">
      They are angled or cut short.{" "}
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
}

/** The figure's options: size, text and the pair marked on the left; what it draws on the right. */
function FigureOptionsForm({ o, set, tests }: FormProps) {
  const pairs = strongestFirst(tests);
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
      </div>
    </div>
  );
}
