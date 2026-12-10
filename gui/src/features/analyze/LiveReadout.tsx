import clsx from "clsx";
import type { StatRow } from "./labels";
import s from "./AnalyzePanel.module.css";

/** The key numbers pinned under the preview status, beside the image; dimmed while the next preview computes. */
export function LiveReadout({ rows, computing }: { rows: StatRow[]; computing: boolean }) {
  return (
    <dl className={clsx(s.live, computing && s.stale)} aria-label="Live results" aria-busy={computing}>
      {rows.map((r) => (
        <div key={r.key} className={s.liveCell} title={r.hint}>
          <dt className={s.liveLabel}>{r.label}</dt>
          <dd className={s.liveValue}>
            {r.value}
            {/* a real space, so the value reads and copies as "22.4 µm", as the rest of the interface writes it */}
            {r.unit && r.value !== "—" && (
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
