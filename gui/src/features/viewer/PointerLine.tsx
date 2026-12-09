import type { StackMeta } from "@/api/types";
import { useApp, type Cursor } from "@/app/store";
import { fmtNumber } from "@/lib/format";
import { describeCalibration } from "./maths";
import s from "./Viewer.module.css";

const um = (v: number) => fmtNumber(v, v < 10 ? 2 : 1);

/** "Pointer at 326, 438 µm, value 142" (with the depth when the plane is not the one looked down on). */
export function pointerText(cursor: Cursor, voxel: StackMeta["voxel_size_um"], withDepth: boolean): string {
  const [vz, vy, vx] = voxel;
  const depth = withDepth ? `, ${um(cursor.z * vz)} µm deep` : "";
  const value = cursor.value != null ? `, value ${cursor.value}` : "";
  return `Pointer at ${um(cursor.x * vx)}, ${um(cursor.y * vy)} µm${depth}${value}`;
}

/** "512 × 512 × 100 px, 2.49 µm per pixel, 4.8 µm between slices": the stack's size and calibration. */
export function factsText(meta: StackMeta): string {
  const [, nz, ny, nx] = meta.shape;
  const [vz, vy, vx] = meta.voxel_size_um;
  const size = nz > 1 ? `${nx} × ${ny} × ${nz} px` : `${nx} × ${ny} px`;
  const pixel = vx === vy ? `${um(vx)} µm per pixel` : `${um(vx)} × ${um(vy)} µm per pixel`;
  const slices = nz > 1 ? `, ${um(vz)} µm between slices` : "";
  const cal = describeCalibration(meta.voxel_size_source).calibrated ? "" : " (not calibrated)";
  return `${size}, ${pixel}${slices}${cal}`;
}

/** The one line under the image: what is under the pointer, else the stack's size and calibration. */
export function PointerLine({ meta, withDepth, projection }: { meta: StackMeta; withDepth: boolean; projection: string | null }) {
  const cursor = useApp((st) => st.cursor);
  const text = cursor ? pointerText(cursor, meta.voxel_size_um, withDepth) : (projection ?? factsText(meta));
  return (
    <p className={s.pointer} aria-live="off">
      {text}
    </p>
  );
}
