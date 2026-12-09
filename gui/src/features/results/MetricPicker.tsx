import { useState } from "react";
import type { AnalysisId } from "@/api/types";
import { Button } from "@/components";
import { safeLocalStorage } from "@/lib/storage";
import type { MetricSpec } from "./summaryModel";
import x from "./extras.module.css";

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
 * The measures the Summary charts, remembered per analysis: the registry's usual set
 * until the user picks others. Charts follow the usual set's order, then the table's.
 */
export function useChosenMetrics(tool: AnalysisId, all: readonly MetricSpec[], usual: readonly MetricSpec[]) {
  const [stored, setStored] = useState<string[] | null>(() => readChosen(tool));
  const chosen = new Set(stored ?? usual.map((m) => m.column));
  const shown = [...usual.filter((m) => chosen.has(m.column)), ...all.filter((m) => chosen.has(m.column) && !usual.some((u) => u.column === m.column))];
  const choose = (next: string[] | null) => {
    setStored(next);
    writeChosen(tool, next);
  };
  return { chosen, shown, choose };
}

interface MetricPickerProps {
  all: readonly MetricSpec[];
  chosen: ReadonlySet<string>;
  /** The new set of columns, or null for the usual set. */
  onChoose: (next: string[] | null) => void;
}

/** A disclosure listing every measure of the per-sample table as a checkbox, each named and explained by the metric dictionary. */
export function MetricPicker({ all, chosen, onChoose }: MetricPickerProps) {
  const shown = all.filter((m) => chosen.has(m.column)).length;
  const toggle = (column: string, on: boolean) =>
    onChoose(all.map((m) => m.column).filter((c) => (c === column ? on : chosen.has(c))));
  return (
    <details className={x.picker}>
      <summary className={x.pickerSummary}>
        Choose measures ({shown} of {all.length} shown)
      </summary>
      <div className={x.pickerBody}>
        <fieldset className={x.pickerList}>
          <legend className="visually-hidden">Measures to chart</legend>
          {all.map((m) => (
            <label key={m.column} className={x.pickerItem} title={m.help || undefined}>
              <input type="checkbox" checked={chosen.has(m.column)} onChange={(e) => toggle(m.column, e.target.checked)} />
              <span>
                {m.label}
                {m.unit && m.format === "number" && <span className={x.unit}> ({m.unit})</span>}
              </span>
            </label>
          ))}
        </fieldset>
        <div className={x.pickerActions}>
          <Button variant="secondary" size="sm" onClick={() => onChoose(null)}>
            Usual measures
          </Button>
          <Button variant="secondary" size="sm" onClick={() => onChoose(all.map((m) => m.column))}>
            All measures
          </Button>
        </div>
      </div>
    </details>
  );
}
