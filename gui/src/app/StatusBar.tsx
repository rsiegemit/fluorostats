import { useApp } from "./store";
import { useMeta } from "@/api/hooks";
import { fmtNumber } from "@/lib/format";
import s from "./StatusBar.module.css";

const fmt = (v: number, d = 2) => fmtNumber(v, d);

/** The open stack's facts and what is under the cursor. */
export function StatusBar() {
  const path = useApp((st) => st.stackPath);
  const cursor = useApp((st) => st.cursor);
  const index = useApp((st) => st.index);
  const axis = useApp((st) => st.axis);
  const viewMode = useApp((st) => st.viewMode);
  const { data: meta } = useMeta(path);
  if (!meta) return <footer className={s.bar}><span className={s.muted}>No stack open</span></footer>;
  const [, nz, ny, nx] = meta.shape;
  const [vz, vy, vx] = meta.voxel_size_um;
  return (
    <footer className={s.bar}>
      <span className={s.name}>{meta.name}</span>
      <span>{nx} × {ny} × {nz} px</span>
      <span>{fmt(vx)} × {fmt(vy)} × {fmt(vz)} µm per voxel{meta.voxel_size_source.includes("default") ? " (not calibrated)" : ""}</span>
      {viewMode === "slice" && axis !== "z" ? (
        <span>
          {axis === "y" ? `Row ${index.y + 1} of ${ny}` : `Column ${index.x + 1} of ${nx}`}
        </span>
      ) : (
        <span title="Depth of the current plane below the first">z {fmt(index.z * vz, 1)} µm</span>
      )}
      <span className={s.cursor}>
        {cursor ? `x ${cursor.x}  y ${cursor.y}  z ${cursor.z}${cursor.value != null ? `  value ${cursor.value}` : ""}` : ""}
      </span>
    </footer>
  );
}
