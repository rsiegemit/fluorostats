import clsx from "clsx";
import type { StatRow } from "./labels";
import s from "./AnalyzePanel.module.css";

/** What a formatter gives for a value it does not have. */
const NONE = "—";

/** The key numbers pinned under the preview status, beside the image; dimmed while the next preview computes. */
export function LiveReadout({ rows, computing }: { rows: StatRow[]; computing: boolean }) {
  return (
    <dl className={clsx(s.live, computing && s.stale)} aria-label="Live results" aria-busy={computing}>
      {rows.map((r) => (
        <div key={r.key} className={s.liveCell} title={r.hint}>
          <dt className={s.liveLabel}>{r.label}</dt>
          {/* a number this preview has none for is said in words at body size, never a large dash that reads as a glitch */}
          <dd className={clsx(s.liveValue, r.value === NONE && s.liveNone)}>
            {r.value === NONE ? "Not measured" : r.value}
            {/* a real space, so the value reads and copies as "22.4 µm", as Stat writes it */}
            {r.unit && r.value !== NONE && (
              <>
                {" "}
                <span className={s.liveUnit}>{r.unit}</span>
              </>
            )}
          </dd>
        </div>
      ))}
    </dl>
  );
}
