import clsx from "clsx";
import { ArrowDown, ArrowUp, CircleDashed } from "lucide-react";
import { fmtNumber } from "@/lib/format";
import type { Structure, StructureSortKey } from "./labels";
import s from "./Results.module.css";

export interface StructureSort {
  key: StructureSortKey;
  desc: boolean;
}

const COLUMNS: { key: StructureSortKey; label: string; unit?: string; fmt: (v: number | null) => string }[] = [
  { key: "diameter", label: "Diameter", unit: "µm", fmt: (v) => fmtNumber(v) },
  { key: "depth", label: "Depth", unit: "µm", fmt: (v) => fmtNumber(v) },
  { key: "enrichment", label: "Brighter", fmt: (v) => (v === null ? "—" : `${v.toFixed(2)}×`) },
  { key: "sphericity", label: "Round", fmt: (v) => (v === null ? "—" : v.toFixed(2)) },
];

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
                {c.unit && <span className={s.thUnit}>{c.unit}</span>}
                {on && (sort.desc ? <ArrowDown size={12} strokeWidth={1.75} aria-hidden="true" /> : <ArrowUp size={12} strokeWidth={1.75} aria-hidden="true" />)}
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
}

/** One structure: focusable, and chosen by click, Enter or Space. */
export function StructureRow({ row, slice, picked, onChoose }: StructureRowProps) {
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
          {i === 0 && row.truncated && <CircleDashed size={12} strokeWidth={1.75} className={s.partial} aria-label="touches the stack edge" />}
          {c.fmt(row[c.key])}
        </td>
      ))}
    </tr>
  );
}
