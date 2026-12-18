import { uncalibratedAxes } from "./maths";
import type { StackMeta } from "@/api/types";
import { useApp, type Cursor } from "@/app/store";
import type { PreviewObject } from "@/api/client";
import { fmtNumber, fmtValue } from "@/lib/format";
import s from "./Viewer.module.css";
import clsx from "clsx";
import { useDepthWords } from "./DepthColumn";
import type { Step } from "./StackFoot";
import { objectText, useObjectAt } from "./useObjectAt";

const um = (v: number) => fmtNumber(v, v < 10 ? 2 : 1);

/** "Pointer at 326, 438 µm, value 142" (with the depth when the plane is not the one looked down on). */
export function pointerText(cursor: Cursor, voxel: StackMeta["voxel_size_um"], withDepth: boolean, source = ""): string {
  const [vz, vy, vx] = voxel;
  // a size the file does not record: where the pointer is in pixels and slices, never in placeholder µm
  const unknown = uncalibratedAxes(source);
  const depth = withDepth ? (unknown.has("z") ? `, slice ${cursor.z + 1}` : `, ${fmtValue(cursor.z * vz, 1)} µm deep`) : "";
  const value = cursor.value != null ? `, value ${Number.isInteger(cursor.value) ? cursor.value : fmtNumber(cursor.value, 2)}` : "";
  // x and y at one precision, the coarser one's, so "9.99, 12.3" never mixes two and one decimals
  const [x, y] = [cursor.x * vx, cursor.y * vy];
  const digits = Math.max(x, y) < 10 ? 2 : 1;
  const at = unknown.has("x") || unknown.has("y") ? `${cursor.x}, ${cursor.y} px` : `${fmtValue(x, digits)}, ${fmtValue(y, digits)} µm`;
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

/** The line's words: over a counted object, the object alone (its centre and depth are what the pointer's own place would say,
    and a longer line lost its depth to the cut at 1100 px); else where the pointer is; else the stack's size and calibration. */
export function lineText(cursor: Cursor | null, object: PreviewObject | null, meta: StackMeta, withDepth: boolean, projection: string | null): string {
  if (!cursor) return projection ?? factsText(meta);
  if (object) return objectText(object, meta.voxel_size_um, meta.voxel_size_source);
  return pointerText(cursor, meta.voxel_size_um, withDepth, meta.voxel_size_source);
}

/** The plane on screen, in words, for the strip the depth column narrows to: "28.8 µm · slice 7 · 4 found". */
function DepthWords({ step }: { step: Step }) {
  const { depth, plane, foundText } = useDepthWords(step);
  return (
    <span className={s.pointerWords} aria-hidden="true">
      {[depth, plane, foundText].filter(Boolean).join(" · ")}
    </span>
  );
}

/** The one line under the image: what is under the pointer (and the counted object there, when the outlines show
    objects), else the stack's size and calibration. With the depth column a strip (`strip`: the depth's step), the plane's
    own words come first on it, never on the image; the depth slider says the same to a screen reader. */
export function PointerLine({ meta, withDepth, projection, strip = null }: { meta: StackMeta; withDepth: boolean; projection: string | null; strip?: Step | null }) {
  const cursor = useApp((st) => st.cursor);
  const object = useObjectAt();
  const text = lineText(cursor, object, meta, withDepth, projection);
  return (
    <p className={clsx(s.pointer, strip && s.pointerStrip)} aria-live="off">
      {strip && <DepthWords step={strip} />}
      {strip ? <span className={s.pointerText}>{text}</span> : text}
    </p>
  );
}
