import clsx from "clsx";
import { useMemo, useState } from "react";
import { ArrowDown, ArrowUp, CircleDashed } from "lucide-react";
import { useApp } from "@/app/store";
import { fmtNumber } from "@/lib/format";
import { sliceOf, sortStructures, type Structure, type StructureSortKey } from "./labels";
import s from "./Results.module.css";

const COLUMNS: { key: StructureSortKey; label: string; unit?: string; fmt: (v: number | null) => string }[] = [
  { key: "diameter", label: "Diameter", unit: "µm", fmt: (v) => fmtNumber(v) },
  { key: "depth", label: "Depth", unit: "µm", fmt: (v) => fmtNumber(v) },
  { key: "enrichment", label: "Brighter", fmt: (v) => (v === null ? "—" : `${v.toFixed(2)}×`) },
  { key: "sphericity", label: "Round", fmt: (v) => (v === null ? "—" : v.toFixed(2)) },
];
const PAGE = 100;

/** The structures found, sortable; choosing one shows its slice in the viewer. */
export function StructureTable({ rows, voxelZUm, nSlices }: { rows: Structure[]; voxelZUm: number; nSlices: number }) {
  const [sort, setSort] = useState<{ key: StructureSortKey; desc: boolean }>({ key: "diameter", desc: true });
  const [all, setAll] = useState(false);
  const [picked, setPicked] = useState<number | null>(null);
  const setIndex = useApp((st) => st.setIndex);
  const sorted = useMemo(() => sortStructures(rows, sort.key, sort.desc), [rows, sort]);
  const shown = all ? sorted : sorted.slice(0, PAGE);
  const anyTruncated = rows.some((r) => r.truncated);

  const go = (r: Structure) => {
    const z = sliceOf(r.zUm, voxelZUm, nSlices);
    if (z === null) return;
    setPicked(r.label);
    setIndex("z", z);
  };

  return (
    <div className={s.tableWrap}>
      <div className={s.tableScroll}>
        <table className={s.table}>
          <caption className={s.srOnly}>Structures found. Choose a row to show its slice in the viewer.</caption>
          <thead>
            <tr>
              {COLUMNS.map((c) => {
                const on = sort.key === c.key;
                return (
                  <th key={c.key} scope="col" aria-sort={on ? (sort.desc ? "descending" : "ascending") : "none"}>
                    <button type="button" className={clsx(s.sortBtn, on && s.sortOn)} onClick={() => setSort({ key: c.key, desc: on ? !sort.desc : true })}>
                      {c.label}
                      {c.unit && <span className={s.thUnit}>{c.unit}</span>}
                      {on && (sort.desc ? <ArrowDown size={12} strokeWidth={1.75} aria-hidden="true" /> : <ArrowUp size={12} strokeWidth={1.75} aria-hidden="true" />)}
                    </button>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {shown.map((r) => {
              const z = sliceOf(r.zUm, voxelZUm, nSlices);
              return (
                <tr
                  key={r.label}
                  tabIndex={0}
                  className={clsx(s.row, picked === r.label && s.rowOn)}
                  aria-label={`Structure ${r.label}${z !== null ? `, show slice ${z + 1}` : ""}`}
                  onClick={() => go(r)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      go(r);
                    }
                  }}
                >
                  {COLUMNS.map((c, i) => (
                    <td key={c.key}>
                      {i === 0 && r.truncated && <CircleDashed size={12} strokeWidth={1.75} className={s.partial} aria-label="touches the stack edge" />}
                      {c.fmt(r[c.key])}
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className={s.tableFoot}>
        {anyTruncated && (
          <span className={s.legend}>
            <CircleDashed size={12} strokeWidth={1.75} aria-hidden="true" /> Touches the stack edge: size is a lower bound
          </span>
        )}
        {rows.length > PAGE && (
          <button type="button" className={s.linkBtn} onClick={() => setAll(!all)}>
            {all ? `Show first ${PAGE}` : `Show all ${fmtNumber(rows.length, 0)}`}
          </button>
        )}
      </div>
    </div>
  );
}
