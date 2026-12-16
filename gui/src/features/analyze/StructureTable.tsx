import { useMemo, useState } from "react";
import { CircleDashed } from "lucide-react";
import { ICON_SM } from "@/components/icon";
import { useApp } from "@/app/store";
import { fmtNumber } from "@/lib/format";
import { sliceOf, sortStructures, type Structure } from "./labels";
import { StructureHead, StructureRow, structureDecimals, type StructureSort } from "./StructureColumns";
import s from "./Results.module.css";

const PAGE = 100;

/** The structures found, sortable; choosing one shows its slice in the viewer. */
export function StructureTable({ rows, voxelZUm, nSlices }: { rows: Structure[]; voxelZUm: number; nSlices: number }) {
  const [sort, setSort] = useState<StructureSort>({ key: "diameter", desc: true });
  const [all, setAll] = useState(false);
  const [picked, setPicked] = useState<number | null>(null);
  const setIndex = useApp((st) => st.setIndex);
  const sorted = useMemo(() => sortStructures(rows, sort.key, sort.desc), [rows, sort]);
  const shown = all ? sorted : sorted.slice(0, PAGE);
  const anyTruncated = rows.some((r) => r.truncated);
  const decimals = useMemo(() => structureDecimals(rows), [rows]);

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
          <StructureHead sort={sort} onSort={setSort} />
          <tbody>
            {shown.map((r) => (
              <StructureRow key={r.label} row={r} slice={sliceOf(r.zUm, voxelZUm, nSlices)} picked={picked === r.label} onChoose={() => go(r)} decimals={decimals} />
            ))}
          </tbody>
        </table>
      </div>
      <div className={s.tableFoot}>
        {anyTruncated && (
          <span className={s.legend}>
            <CircleDashed {...ICON_SM} aria-hidden="true" /> Touches the stack edge: size is a lower bound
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
