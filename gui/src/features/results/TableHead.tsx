// The Tables tab's column headings: each sortable by a click, resized by dragging or the arrow keys on its edge.

import { useId, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from "react";
import clsx from "clsx";
import { ArrowDown, ArrowUp } from "lucide-react";
import { ICON_SM_STRONG } from "@/components/icon";
import { isMac } from "@/lib/shortcuts";
import type { AnalysisId } from "@/api/types";
import { nextSort, type Column, type Sort } from "./tableModel";
import s from "./TablesTab.module.css";
import { columnLabel } from "@/lib/columnLabel";

interface HeadProps {
  visible: Column[];
  tool: AnalysisId | null;
  sort: Sort | null;
  onSort: (sort: Sort | null) => void;
  widths: ReadonlyMap<string, number>;
  /** A column's new width in px; null: back to its own width. */
  onResize: (name: string, width: number | null) => void;
}

export function TableHead({ visible, tool, sort, onSort, widths, onResize }: HeadProps) {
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
    let dragged = false;
    const move = (m: PointerEvent) => {
      dragged = true;
      onResize(w0 + m.clientX - x0);
    };
    const up = () => {
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      if (!dragged) return;
      // the click that ends a drag lands where the pointer is (Firefox: on the next heading, which it would sort): never a sort
      const swallow = (c: MouseEvent) => {
        c.stopPropagation();
        c.preventDefault();
      };
      window.addEventListener("click", swallow, true);
      window.setTimeout(() => window.removeEventListener("click", swallow, true));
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
const DELTA_READ = "δ > 0: first condition higher";

/** A column header's tooltip: its name in the file, and for Cliff's δ which way it reads. */
/** What a heading's tooltip adds to the file's own column name: how to read δ, what a sample short of its window is. */
const HEAD_READ: Record<string, string> = {
  cliffs_delta: DELTA_READ,
  n_partial: "samples whose stack ends before the window does, so their area covers only part of it",
};
const headTitle = (name: string) => (HEAD_READ[name] ? `${name} · ${HEAD_READ[name]}` : name);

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

/** The narrowest a column is dragged to (px): its heading's first letters and the sort arrow still show. */
export const MIN_COL_W = 48;
/** The widest a column is resized to (px). */
const MAX_COL_W = 1200;
/** One arrow-key press on a column's edge (px), the 8-pt grid's step. */
const COL_STEP = 8;

/** The width a column was given by dragging its edge, applied to its heading and every cell; none: its own width. */
export const widthStyle = (w: number | undefined): CSSProperties | undefined => (w === undefined ? undefined : { width: w, minWidth: w, maxWidth: w });
