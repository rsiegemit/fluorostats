import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api, type PreviewObject } from "@/api/client";
import type { StackMeta } from "@/api/types";
import { useApp, type Cursor } from "@/app/store";
import { fmtNumber, fmtValue } from "@/lib/format";
import { uncalibratedAxes } from "./maths";
import { showsObjects } from "./overlayDisplay";

/** How long the pointer rests on a voxel before the object under it is asked for: a sweep across the image asks once. */
const SETTLE_MS = 60;
/** How long an object looked up stays cached once the pointer has left it. */
const KEEP_MS = 30_000;

const um = (v: number) => fmtNumber(v, v < 10 ? 2 : 1);
/** A position in µm: one decimal, kept ("109.0, 130.2"), so the numbers of a pair and of a line below one another read at one precision. */
const at1 = (v: number) => fmtValue(v, 1);

/**
 * "Object 12: 1,234 µm³, 13.3 µm across, centre at 78.9, 45.6 µm, 12 µm deep": the object under the pointer, its size
 * and where its centre is, in the units the stack is calibrated in (voxels and pixels where it is not, never
 * placeholder µm).
 */
export function objectText(o: PreviewObject, voxel: StackMeta["voxel_size_um"], source = ""): string {
  const [vz, vy, vx] = voxel;
  const [cz, cy, cx] = o.centroid_um;
  const flat = o.area_um2 !== null;
  // a 2D image's object has an area and no depth, so its z (a single plane has none to calibrate) never counts; a stack's has a volume
  const unknown = new Set([...uncalibratedAxes(source)].filter((axis) => !(flat && axis === "z")));
  const [value, cell, units] = flat ? [o.area_um2!, vy * vx, ["pixels", "µm²"]] : [o.volume_um3 ?? 0, vz * vy * vx, ["voxels", "µm³"]];
  const size = unknown.size ? `${fmtNumber(value / cell, 0)} ${units[0]}` : `${fmtNumber(value, 0)} ${units[1]}, ${um(o.eq_diameter_um)} µm across`;
  const at = unknown.has("x") || unknown.has("y") ? `${fmtNumber(cx / vx, 0)}, ${fmtNumber(cy / vy, 0)} px` : `${at1(cx)}, ${at1(cy)} µm`;
  const depth = unknown.has("z") ? `slice ${fmtNumber(cz / vz + 1, 1)}` : `${at1(cz)} µm deep`;
  return `Object ${o.id}: ${size}, centre at ${at}${flat ? "" : `, ${depth}`}`;
}

/** The cursor once it has rested `SETTLE_MS`, or null. */
export function useSettled(cursor: Cursor | null): Cursor | null {
  const [settled, setSettled] = useState<Cursor | null>(null);
  useEffect(() => {
    // the pointer left: where it last rested is forgotten, so re-entering never shows that object again
    if (!cursor) {
      setSettled(null);
      return;
    }
    const t = window.setTimeout(() => setSettled(cursor), SETTLE_MS);
    return () => window.clearTimeout(t);
  }, [cursor]);
  return cursor ? settled : null;
}

/** The counted object under the pointer while the outlines show objects; null elsewhere or before it has answered. */
export function useObjectAt(): PreviewObject | null {
  const overlay = useApp((st) => st.overlay);
  const cursor = useSettled(useApp((st) => st.cursor));
  const id = overlay?.visible && showsObjects(overlay) ? overlay.previewId : null;
  const { data } = useQuery({
    queryKey: ["preview-object", id, cursor?.z, cursor?.y, cursor?.x],
    queryFn: ({ signal }) => api.previewObject(id!, cursor!.z, cursor!.y, cursor!.x, signal),
    enabled: !!id && !!cursor,
    staleTime: Infinity,
    gcTime: KEEP_MS,
  });
  return id && cursor ? (data ?? null) : null;
}
