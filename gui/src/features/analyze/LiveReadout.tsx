import clsx from "clsx";
import { Skeleton } from "@/components";
import type { StatRow } from "./labels";
import s from "./AnalyzePanel.module.css";

/** What a formatter gives for a value it does not have. */
const NONE = "—";
/** What a number not measured says when the analysis gave no reason. */
const NOT_MEASURED = "Not measured on this stack.";

/** A label whose range and unit never break across lines ("0–100 µm" stays whole; the label wraps before it), and whose
    symbol at its end never stands on a line alone ("Penetration constant λ" breaks before "constant", never before "λ"). */
export const unbroken = (label: string) => keptRanges(label).replace(/ (\S{1,2})$/u, " $1");
const keptRanges = (label: string) => label.replace(/(\d)\s*–\s*(\d)/g, "$1⁠–⁠$2").replace(/(\d) (\p{L}+)/gu, "$1 $2");

/** The one reason every unmeasured row gives, when two or more are unmeasured for it: said once, under the numbers. */
export function sharedReason(rows: readonly StatRow[]): string | null {
  const reasons = rows.filter((r) => r.value === NONE).map((r) => r.reason ?? NOT_MEASURED);
  return reasons.length > 1 && reasons.every((r) => r === reasons[0]) ? reasons[0]! : null;
}

/** The key numbers pinned under the preview status, beside the image; dimmed while the next preview computes. */
export function LiveReadout({ rows, computing }: { rows: StatRow[]; computing: boolean }) {
  const shared = computing ? null : sharedReason(rows);
  return (
    <>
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
            {r.value === NONE && !computing && !shared && <dd className={s.liveReason}>{r.reason ?? NOT_MEASURED}</dd>}
          </div>
        ))}
      </dl>
      {/* one reason for every number not measured: once, under them all, not under each */}
      {shared && <p className={s.liveReasonAll}>{shared}</p>}
    </>
  );
}
