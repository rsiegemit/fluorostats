import { Stat } from "@/components";
import type { StatRow } from "./labels";
import s from "./Results.module.css";
import { MISSING } from "@/lib/format";

/** Result rows: label, value, muted unit; the hint is the row's tooltip. A caution several rows share (one stack's
    signal near its noise makes every peak count unreliable) is said once, under the last of them. */
export function StatList({ rows, label }: { rows: StatRow[]; label?: string }) {
  if (rows.length === 0) return null;
  const lastOf = new Map(rows.map((r, i) => [r.caution, i] as const));
  return (
    <div className={s.stats} role="group" aria-label={label}>
      {rows.map((r, i) => (
        <Stat
          key={r.key}
          label={r.label}
          value={r.value}
          unit={r.value === MISSING ? undefined : r.unit}
          hint={r.reason ? `Not measured. ${r.reason}` : r.hint}
          note={r.caution && lastOf.get(r.caution) === i ? r.caution : undefined}
        />
      ))}
    </div>
  );
}
