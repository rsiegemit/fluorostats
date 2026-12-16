// A measure's name with its unit, one form wherever the board names it: panel heads, the results list, a control's accessible name.

import type { MetricSpec } from "../summaryModel";
import { labelWithUnit } from "@/lib/metrics";
import s from "./Board.module.css";

/**
 * A measure's name with its unit as `labelWithUnit` writes it everywhere, split where the unit goes in: the name
 * before and after it, and the unit's own text (" (µm)", ", %"), "" when the name says its unit already.
 */
export function unitParts(label: string, unit: string | null | undefined): [string, string, string] {
  // one form everywhere, the axis's: a name that ends in brackets takes its unit inside them, "Viability (by area, %)" (aes R2, walk-4 N12)
  const full = labelWithUnit(label, unit);
  let head = 0;
  while (head < label.length && label[head] === full[head]) head++;
  let tail = 0;
  while (tail < label.length - head && label[label.length - 1 - tail] === full[full.length - 1 - tail]) tail++;
  return [label.slice(0, head), full.slice(head, full.length - tail), label.slice(label.length - tail)];
}

/** A range in a name ("0–100 µm"): kept on one line, never broken after its dash (r12 desktop X11). */
const RANGE = /(\d[\d.,]*–\d[\d.,]*(?:\s(?:µm|px|slices|h|%))?)/;

/** Text with each range held on one line (`RANGE`), its words otherwise as they are. */
export function NoBreakRanges({ text }: { text: string }) {
  return (
    <>
      {text.split(RANGE).map((part, i) =>
        i % 2 ? (
          <span key={i} className={s.range}>
            {part}
          </span>
        ) : (
          part
        ),
      )}
    </>
  );
}

/** A measure's name with its unit in one form wherever the board names it (panel heads, the results list), the unit in grey. */
const unitOf = (metric: Pick<MetricSpec, "format" | "unit">) => (metric.format === "percent" ? "%" : metric.format === "fold" ? "×" : metric.unit);

/** `MeasureName`'s words as one plain text, for a control's accessible name: its drawn spans would be joined with a stray
    space before the comma ("(µm) , 0–50 µm") in WebKit (r14 desktop L5). */
export const measureText = (metric: Pick<MetricSpec, "label" | "format" | "unit">) => unitParts(metric.label, unitOf(metric)).join("");

export function MeasureName({ metric, className, unitClass }: { metric: Pick<MetricSpec, "label" | "format" | "unit">; className?: string; unitClass?: string }) {
  const [before, unit, after] = unitParts(metric.label, unitOf(metric));
  return (
    <span className={className}>
      <NoBreakRanges text={before} />
      {unit && <span className={unitClass}>{unit}</span>}
      <NoBreakRanges text={after} />
    </span>
  );
}

/** The panel's head: the measure and its unit, one pattern for every measure ("Penetration constant λ (µm)", "Normalised AUC (µm), 0–100 µm"), as its axis reads; the unit in grey. */
export function PanelHead({ id, metric, onTitle }: { id: string; metric: MetricSpec; onTitle?: () => void }) {
  const title = <MeasureName metric={metric} className={s.title} unitClass={s.unit} />;
  return (
    <h2 id={id} className={s.head} aria-label={onTitle ? undefined : measureText(metric)}>
      {onTitle ? (
        <button type="button" className={s.titleButton} aria-label={measureText(metric)} onClick={onTitle}>
          {title}
        </button>
      ) : (
        title
      )}
    </h2>
  );
}
