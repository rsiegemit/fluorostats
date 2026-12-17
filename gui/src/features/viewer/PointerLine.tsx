import { uncalibratedAxes } from "./maths";
import type { StackMeta } from "@/api/types";
import { useApp, type Cursor } from "@/app/store";
import { fmtNumber } from "@/lib/format";
import s from "./Viewer.module.css";
import { objectText, useObjectAt } from "./useObjectAt";

const um = (v: number) => fmtNumber(v, v < 10 ? 2 : 1);

/** "Pointer at 326, 438 µm, value 142" (with the depth when the plane is not the one looked down on). */
export function pointerText(cursor: Cursor, voxel: StackMeta["voxel_size_um"], withDepth: boolean, source = ""): string {
  const [vz, vy, vx] = voxel;
  // a size the file does not record: where the pointer is in pixels and slices, never in placeholder µm
  const unknown = uncalibratedAxes(source);
  const depth = withDepth ? (unknown.has("z") ? `, slice ${cursor.z + 1}` : `, ${um(cursor.z * vz)} µm deep`) : "";
  const value = cursor.value != null ? `, value ${Number.isInteger(cursor.value) ? cursor.value : fmtNumber(cursor.value, 2)}` : "";
  // x and y at one precision, the coarser one's, so "9.99, 12.3" never mixes two and one decimals
  const [x, y] = [cursor.x * vx, cursor.y * vy];
  const digits = Math.max(x, y) < 10 ? 2 : 1;
  const at = unknown.has("x") || unknown.has("y") ? `${cursor.x}, ${cursor.y} px` : `${fmtNumber(x, digits)}, ${fmtNumber(y, digits)} µm`;
  return `Pointer at ${at}${depth}${value}`;
}

/** "512 × 512 × 100 px, 2.49 µm per pixel, 4.8 µm between slices": the stack's size and calibration. */
export function factsText(meta: StackMeta): string {
  const [, nz, ny, nx] = meta.shape;
  const [vz, vy, vx] = meta.voxel_size_um;
  const size = nz > 1 ? `${nx} × ${ny} × ${nz} px` : `${nx} × ${ny} px`;
  // a size the file does not record is said unknown, never shown as its 1 µm placeholder
  const unknown = uncalibratedAxes(meta.voxel_size_source);
  const pixel = unknown.has("x") || unknown.has("y") ? "pixel size not calibrated" : vx === vy ? `${um(vx)} µm per pixel` : `${um(vx)} × ${um(vy)} µm per pixel`;
  const slices = nz > 1 ? (unknown.has("z") ? ", z-step not calibrated" : `, ${um(vz)} µm between slices`) : "";
  return `${size}, ${pixel}${slices}`;
}

/** The one line under the image: what is under the pointer (and the counted object there, when the outlines show
    objects), else the stack's size and calibration. */
export function PointerLine({ meta, withDepth, projection }: { meta: StackMeta; withDepth: boolean; projection: string | null }) {
  const cursor = useApp((st) => st.cursor);
  const object = useObjectAt();
  const at = cursor ? pointerText(cursor, meta.voxel_size_um, withDepth, meta.voxel_size_source) : null;
  const text = at ? (object ? `${at}. ${objectText(object, meta.voxel_size_um, meta.voxel_size_source)}` : at) : (projection ?? factsText(meta));
  return (
    <p className={s.pointer} aria-live="off">
      {text}
    </p>
  );
}
