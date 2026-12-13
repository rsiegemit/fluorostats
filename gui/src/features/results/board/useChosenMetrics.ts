import { useState } from "react";
import type { AnalysisId } from "@/api/types";
import { safeLocalStorage } from "@/lib/storage";
import type { MetricSpec } from "../summaryModel";

const storageKey = (tool: AnalysisId) => `fluorostats.summary.measures.${tool}`;

function readChosen(tool: AnalysisId): string[] | null {
  try {
    const raw = safeLocalStorage()?.getItem(storageKey(tool));
    const parsed: unknown = raw ? JSON.parse(raw) : null;
    return Array.isArray(parsed) ? parsed.filter((c): c is string => typeof c === "string") : null;
  } catch {
    return null;
  }
}

function writeChosen(tool: AnalysisId, chosen: readonly string[] | null) {
  try {
    const store = safeLocalStorage();
    if (chosen === null) store?.removeItem(storageKey(tool));
    else store?.setItem(storageKey(tool), JSON.stringify(chosen));
  } catch {
    // blocked storage: the choice lasts until the page closes
  }
}

/**
 * The measures on the board, remembered per analysis: the registry's usual set until the
 * user adds or takes off others. Panels follow the usual set's order, then the table's.
 */
export function useChosenMetrics(tool: AnalysisId, all: readonly MetricSpec[], usual: readonly MetricSpec[]) {
  const [stored, setStored] = useState<string[] | null>(() => readChosen(tool));
  // measures the board adds of its own (`withAdded`) that the user took off: off while the board is open
  const [dismissed, setDismissed] = useState<ReadonlySet<string>>(new Set());
  const chosen = new Set(stored ?? usual.map((m) => m.column));
  const shown = [...usual.filter((m) => chosen.has(m.column)), ...all.filter((m) => chosen.has(m.column) && !usual.some((u) => u.column === m.column))];
  const choose = (next: string[] | null) => {
    setStored(next);
    writeChosen(tool, next);
  };
  /** Put a measure on the board or take it off. */
  const toggle = (column: string, on: boolean) => {
    setDismissed((d) => new Set([...d].filter((c) => c !== column).concat(on ? [] : [column])));
    choose(all.map((m) => m.column).filter((c) => (c === column ? on : chosen.has(c))));
  };
  /** Back to the usual measures. */
  const reset = () => {
    setDismissed(new Set());
    choose(null);
  };
  /** `shown` and the measures the board adds of its own (`added`), less any the user took off. */
  const withAdded = (added: readonly MetricSpec[]) => [...shown, ...added.filter((m) => !dismissed.has(m.column))];
  return { chosen, shown, choose, toggle, reset, withAdded };
}
