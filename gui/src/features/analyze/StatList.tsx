import { Stat } from "@/components";
import type { StatRow } from "./labels";
import s from "./Results.module.css";

/** Result rows: label, value, muted unit; the hint is the row's tooltip. */
export function StatList({ rows, label }: { rows: StatRow[]; label?: string }) {
  if (rows.length === 0) return null;
  return (
    <div className={s.stats} role="group" aria-label={label}>
      {rows.map((r) => (
        <Stat key={r.key} label={r.label} value={r.value} unit={r.value === "—" ? undefined : r.unit} hint={r.reason ? `Not measured. ${r.reason}` : r.hint} note={r.caution} />
      ))}
    </div>
  );
}
