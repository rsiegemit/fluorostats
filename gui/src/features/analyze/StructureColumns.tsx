import clsx from "clsx";
import { ArrowDown, ArrowUp, CircleDashed } from "lucide-react";
import { ICON_SM } from "@/components/icon";
import { fmtFold, sig3, MISSING } from "@/lib/format";
import { columnDecimals } from "@/features/results/columnNames";
import type { Structure, StructureSortKey } from "./labels";
import s from "./Results.module.css";
import { shownUnits } from "@/lib/metrics";

export interface StructureSort {
  key: StructureSortKey;
  desc: boolean;
}

/** `v` with exactly `decimals` decimals (a column's own, `columnDecimals`), or three significant figures without. */
function fixed(v: number | null, decimals: number | undefined): string {
  if (v === null || !Number.isFinite(v)) return MISSING;
  if (decimals === undefined) return sig3(v).toLocaleString("en-US");
  return v.toLocaleString("en-US", { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
}

const COLUMNS: { key: StructureSortKey; label: string; unit?: string; fmt: (v: number | null, decimals: number | undefined) => string }[] = [
  { key: "diameter", label: "Diameter", unit: "µm", fmt: fixed },
  { key: "depth", label: "Depth", unit: "µm", fmt: fixed },
  { key: "enrichment", label: "Brighter", fmt: (v, d) => fmtFold(v, d ?? 2, true) },
  { key: "sphericity", label: "Round", fmt: (v) => (v === null ? MISSING : v.toFixed(2)) },
];

/** Each column's decimals over every structure listed, so values beside each other read alike ("80" beside "147"). */
export function structureDecimals(rows: readonly Structure[]): Partial<Record<StructureSortKey, number>> {
  const out: Partial<Record<StructureSortKey, number>> = {};
  for (const c of COLUMNS) {
    const d = columnDecimals(rows.map((r) => r[c.key]).filter((v): v is number => typeof v === "number"));
    if (d !== undefined) out[c.key] = d;
  }
  return out;
}

/** Column headers that sort the table: a second choice of the same column flips its direction. */
export function StructureHead({ sort, onSort }: { sort: StructureSort; onSort: (sort: StructureSort) => void }) {
  return (
    <thead>
      <tr>
        {COLUMNS.map((c) => {
          const on = sort.key === c.key;
          return (
            <th key={c.key} scope="col" aria-sort={on ? (sort.desc ? "descending" : "ascending") : "none"}>
              <button type="button" className={clsx(s.sortBtn, on && s.sortOn)} onClick={() => onSort({ key: c.key, desc: on ? !sort.desc : true })}>
                {c.label}
                {c.unit && <span className={s.thUnit}>{shownUnits(c.unit)}</span>}
                {on && (sort.desc ? <ArrowDown {...ICON_SM} aria-hidden="true" /> : <ArrowUp {...ICON_SM} aria-hidden="true" />)}
              </button>
            </th>
          );
        })}
      </tr>
    </thead>
  );
}

interface StructureRowProps {
  row: Structure;
  /** The z slice the structure sits in, or null when it cannot be placed. */
  slice: number | null;
  picked: boolean;
  onChoose: () => void;
  /** Each column's decimals (`structureDecimals`). */
  decimals: Partial<Record<StructureSortKey, number>>;
}

/** One structure: focusable, and chosen by click, Enter or Space. */
export function StructureRow({ row, slice, picked, onChoose, decimals }: StructureRowProps) {
  return (
    <tr
      tabIndex={0}
      className={clsx(s.row, picked && s.rowOn)}
      aria-label={`Structure ${row.label}${slice !== null ? `, show slice ${slice + 1}` : ""}`}
      onClick={onChoose}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onChoose();
        }
      }}
    >
      {COLUMNS.map((c, i) => (
        <td key={c.key}>
          {i === 0 && row.truncated && <CircleDashed {...ICON_SM} className={s.partial} aria-label="touches the stack edge" />}
          {c.fmt(row[c.key], decimals[c.key])}
        </td>
      ))}
    </tr>
  );
}
