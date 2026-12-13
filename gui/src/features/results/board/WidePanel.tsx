// A result panel opened in place, with its tool across the board under it, and what the panel's tools share.

import { useEffect, useRef, type CSSProperties, type KeyboardEvent, type ReactNode } from "react";
import clsx from "clsx";
import { useNavigate } from "react-router-dom";
import { defaultValues } from "@/components";
import { useApp } from "@/app/store";
import { useAnalyses } from "@/api/hooks";
import { useAnalyze } from "@/features/analyze/analyzeStore";
import { dirname } from "@/lib/format";
import type { MetricSpec, StripGroup } from "../summaryModel";
import type { Board } from "./useBoard";
import { PanelHead } from "./MeasureName";
import { runSettingsFor } from "./runFacts";
import s from "./Board.module.css";

/** Open a sample's stack in Explore under the run's own analysis and settings, so its numbers are the dot's (r7 H2). */
export function useOpenInExplore(board: Pick<Board, "run" | "tool">) {
  const navigate = useNavigate();
  const openStack = useApp((st) => st.openStack);
  const applyRun = useAnalyze((st) => st.applyRun);
  const analysis = useAnalyses().data?.find((a) => a.id === board.tool);
  return (path: string) => {
    if (analysis) {
      const { values, blank, blanks, name } = runSettingsFor(analysis, board.run, path);
      applyRun({ name, analysis: analysis.id, stack: path, ...(blanks && { blanks }) }, { ...defaultValues(analysis.params), ...values }, blank === undefined ? null : { folder: dirname(path), path: blank });
    }
    openStack(path);
    navigate("/");
  };
}

/** The state a panel shares with its tools: its measure, its samples and tests, and its actions. */
export interface PanelContext {
  board: Board;
  metric: MetricSpec;
  headId: string;
  groups: StripGroup[];
  actions: ReactNode;
  samples: ReactNode;
  onClose: () => void;
  /** The panel's place on the board, which keeps it in its cell and puts an opened tool under its row. */
  index: number;
  /** The board columns it spans (the last panel takes what its row leaves). */
  span: number;
}

/** A panel's place on the board as the CSS its grid orders by (Board.module.css, .panel and .expansion), and the columns it spans. */
export const atStyle = (index: number, span = 1) => ({ "--at": index, "--span": span }) as CSSProperties;

/** The element id of a measure's panel, which the results list scrolls to. */
export const panelId = (column: string) => `result-${column}`;

/**
 * A panel opened in place: the result stays in its cell, and the tool opens as a row of
 * its own under the panel's row, across the board. No other panel changes column; the
 * rows below move down by the tool's height.
 */
/** How long after a tool opens a closing palette may still hand focus back to the page. */
const FOCUS_SETTLE_MS = 150;

export function WidePanel({ ctx, tool, left, onCopy, copyState, children }: { ctx: PanelContext; tool: string; left: ReactNode; onCopy: () => void; copyState: string; children: ReactNode }) {
  const ref = useRef<HTMLElement>(null);
  const head = useRef<HTMLSpanElement>(null);
  // the tool opens under the row: keep it in view; opened from the palette or an address (focus on nothing, or on the
  // run's title that arrival gave it), focus moves to the tool's head, never away from a control the user is on (a11y R6)
  useEffect(() => {
    ref.current?.scrollIntoView({ block: "nearest" });
    const lost = () => {
      const at = document.activeElement;
      return !at || at === document.body || at.tagName === "H1";
    };
    const land = () => lost() && head.current?.focus({ preventScroll: true });
    land();
    // a palette that closed as the tool opened hands focus back a moment later (Firefox): landed again then, once
    const later = window.setTimeout(land, FOCUS_SETTLE_MS);
    return () => window.clearTimeout(later);
  }, []);
  const { onClose } = ctx;
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === "Escape" && e.target instanceof HTMLElement && e.target.tagName !== "SELECT") onClose();
  };
  return (
    <>
      <section id={panelId(ctx.metric.column)} className={clsx(s.panel, s.opened)} style={atStyle(ctx.index, ctx.span)} aria-labelledby={ctx.headId} onKeyDown={onKeyDown}>
        <div className={s.headRow}>
          <PanelHead id={ctx.headId} metric={ctx.metric} />
          {ctx.actions}
        </div>
        {left}
        {ctx.samples}
      </section>
      <section ref={ref} className={s.expansion} style={{ ...atStyle(ctx.index), "--row-end": ctx.index | 1 } as CSSProperties} aria-label={tool} onKeyDown={onKeyDown}>
        <div className={s.toolHead}>
          <span ref={head} className={s.toolName} tabIndex={-1}>
            {tool}
          </span>
          <button type="button" className={s.quiet} onClick={onCopy}>
            {copyState}
          </button>
          <button type="button" className={s.quiet} onClick={ctx.onClose}>
            Close
          </button>
        </div>
        {children}
      </section>
    </>
  );
}
