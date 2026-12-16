import { useCallback, useMemo, useRef, useState, type RefCallback } from "react";
import { useAnalyses, useCommandCatalog } from "@/api/hooks";
import { fileLabels, type FileLabels } from "./columnNames";
import type { AnalysisId } from "@/api/types";
import { summarySpec, type SummarySpec } from "@/lib/analyses";

/** An analysis's Summary, its file names as the catalog serves them (null until the catalog is read, or for no analysis). */
export function useSummarySpec(tool: AnalysisId | null): SummarySpec | null {
  const { data: catalog } = useAnalyses();
  return tool ? summarySpec(tool, catalog) : null;
}

/** A run's tables in words, as the analysis and command catalogs name them, its own analysis's (`tool`) first
    (`fileLabels`; none until they are read). */
export function useFileLabels(tool: string | null = null): FileLabels {
  const { data: catalog } = useAnalyses();
  const { data: commands } = useCommandCatalog();
  return useMemo(() => fileLabels(catalog, commands, tool), [catalog, commands, tool]);
}

/**
 * A chart's width in its place `measured` px wide: the place's own width once it is laid out,
 * however narrow (a 320 px window at 400 % zoom), so a chart never pushes its page sideways;
 * `before` only for the frame before the place is measured.
 */
export const chartWidth = (measured: number, before: number) => (measured > 0 ? measured : before);

/** The content width of an element, kept current as it resizes (charts). */
export function useWidth<T extends HTMLElement>(): [RefCallback<T>, number] {
  const [width, setWidth] = useState(0);
  const observer = useRef<ResizeObserver | null>(null);
  const ref = useCallback((el: T | null) => {
    observer.current?.disconnect();
    observer.current = null;
    if (!el) return;
    setWidth(el.clientWidth);
    if (typeof ResizeObserver === "undefined") return;
    observer.current = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect.width;
      if (w !== undefined) setWidth(Math.floor(w));
    });
    observer.current.observe(el);
  }, []);
  return [ref, width];
}
