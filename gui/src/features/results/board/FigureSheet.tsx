import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Button, Dialog, Field, Notice, Segmented, Select, Switch, Tooltip } from "@/components";
import { CommandDialog } from "@/features/commands/CommandDialog";
import { chartFileName, savePng, saveSvg } from "@/lib/chartExport";
import { downloadBlob } from "@/lib/download";
import type { MetricSpec } from "../summaryModel";
import type { Pair } from "./compare";
import { axisTitle } from "@/lib/metrics";
import { figureCaption, FIGURE_WIDTHS, figureSize, startWidth, widerFigure, type FigureOptions } from "./figure";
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
async function exportFigure(svg: SVGSVGElement, title: string, format: FigureOptions["format"], pngScale: number, caption: string): Promise<void> {
  if (format === "svg") await saveSvg(svg, title);
  else await savePng(svg, title, pngScale);
  // a moment apart: a browser may refuse a second download that follows at once
  await new Promise((resolve) => window.setTimeout(resolve, CAPTION_AFTER_MS));
  await downloadBlob(new Blob([caption], { type: "text/plain" }), `${chartFileName(title)}-caption.txt`);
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

/** Make a figure: the exported figure, live, at its real proportions; export it as it looks, with a caption beside it. */
export function FigureSheet({ board, metric, onClose }: { board: Board; metric: MetricSpec; onClose: () => void }) {
  const tests = board.testsOf(metric.column);
  const groups = board.groupsOf(metric.column);
  // many conditions start wider, so their names fit under their columns
  const [o, setO] = useState<FigureOptions>({ kind: "dots", width: startWidth(groups.length), pt: 7, dots: true, values: true, counts: true, pair: null, format: "png" });
  const [error, setError] = useState<string | null>(null);
  const [pdf, setPdf] = useState(false);
  const art = useRef<HTMLDivElement>(null);
  const [artboard, room] = useWidth<HTMLDivElement>();
  const set = <K extends keyof FigureOptions>(k: K, v: FigureOptions[K]) => setO((x) => ({ ...x, [k]: v }));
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
    exportFigure(svg, metric.label, o.format, size.pngScale, figureCaption(metric, groups, marked, board.familyOf(metric.column))).catch((e: unknown) =>
      setError(`Could not export: ${e instanceof Error ? e.message : String(e)}.`),
    );
  };

  const footer = <FigureFooter format={o.format} onFormat={(v) => set("format", v)} onPdf={() => setPdf(true)} onSave={save} />;
  if (pdf) return <CommandDialog command="figure" input={board.perSamplePath} run={parentRunOf(board.run)} given={{ group: board.spec.groupColumn, metric: [metric.column] }} onClose={onClose} />;
  return (
    <Dialog sheet title={TOOLS.figure.name} subtitle={`from ${metric.label}`} onClose={onClose} footer={footer}>
      <Segmented label="Kind of figure" value={o.kind} onChange={(v) => set("kind", v)} options={[{ value: "dots", label: "Dots and means" }, { value: "box", label: "Box and dots" }]} />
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
            figure={{ axisTitle: axisTitle(metric), fontPx: size.fontPx }}
          />
          </div>
        </Scaled>
      </div>
      {wider && <CrowdedNotice label={wider.label} onWiden={() => set("width", wider.width)} />}
      {error && <Notice tone="error">{error}</Notice>}
      <FigureOptionsForm o={o} set={set} tests={tests} />
    </Dialog>
  );
}

/** The sheet's footer: the command's vector PDF, the format, and the export. */
function FigureFooter({ format, onFormat, onPdf, onSave }: { format: FigureOptions["format"]; onFormat: (v: FigureOptions["format"]) => void; onPdf: () => void; onSave: () => void }) {
  return (
    <>
      <Tooltip content="A vector PDF, drawn by the figure command">
        <Button variant="quiet" onClick={onPdf}>
          PDF…
        </Button>
      </Tooltip>
      <Segmented label="Format" value={format} onChange={onFormat} options={[{ value: "png", label: "PNG" }, { value: "svg", label: "SVG" }]} />
      <Tooltip content="A caption with the statistics is saved beside it">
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
  set: <K extends keyof FigureOptions>(k: K, v: FigureOptions[K]) => void;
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
      </div>
    </div>
  );
}
