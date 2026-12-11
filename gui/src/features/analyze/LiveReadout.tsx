import clsx from "clsx";
import { Skeleton } from "@/components";
import type { StatRow } from "./labels";
import s from "./AnalyzePanel.module.css";

/** What a formatter gives for a value it does not have. */
const NONE = "—";

/** A label whose range and unit never break across lines ("0–100 µm" stays whole; the label wraps before it). */
export const unbroken = (label: string) => label.replace(/(\d)\s*–\s*(\d)/g, "$1⁠–⁠$2").replace(/(\d) (\p{L}+)/gu, "$1 $2");

/** The key numbers pinned under the preview status, beside the image; dimmed while the next preview computes. */
export function LiveReadout({ rows, computing }: { rows: StatRow[]; computing: boolean }) {
  return (
    <dl className={clsx(s.live, computing && s.stale)} aria-label="Live results" aria-busy={computing}>
      {rows.map((r) => (
        <div key={r.key} className={s.liveCell} title={r.hint}>
          <dt className={s.liveLabel}>{unbroken(r.label)}</dt>
          <dd className={s.liveValue}>
            {/* while the preview computes, a value not yet had is a placeholder bar, as Results shows, not a verdict */}
            {r.value === NONE ? (
              computing ? (
                <>
                  <Skeleton width="4em" />
                  <span className="visually-hidden">Computing</span>
                </>
              ) : (
                // a number this preview has none for: a quiet dash in the value's own slot, so the row of numbers
                // keeps its line; why is said in words under the label
                <>
                  <span className={s.liveNone} data-none="" aria-hidden="true">
                    {NONE}
                  </span>
                  <span className="visually-hidden">Not measured</span>
                </>
              )
            ) : (
              r.value
            )}
            {/* a real space, so the value reads and copies as "22.4 µm", as Stat writes it */}
            {r.unit && r.value !== NONE && (
              <>
                {" "}
                <span className={s.liveUnit}>{r.unit}</span>
              </>
            )}
          </dd>
          {/* why it is not measured, under the label (the cell stacks bottom-up: this comes last on screen) */}
          {r.value === NONE && !computing && <dd className={s.liveReason}>{r.reason ?? "Not measured on this stack."}</dd>}
        </div>
      ))}
    </dl>
  );
}
