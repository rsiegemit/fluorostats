// What a run's record says in more than one key: where it computed (`backend.record`), which splitting options its
// seeds used, and whether it counted objects (kept apart from record.ts, which holds the Record's rules for every analysis).

import type { DeviceChoice } from "@/api/client";
import { asFinite } from "./format";
import { str, type Obj } from "./jsonValues";

/** The devices a run may compute on (`DEVICES`), by the names Settings and the Record give them. */
export const DEVICE_WORDS: Record<DeviceChoice, string> = { auto: "Automatic", cpu: "CPU", gpu: "GPU" };

/** The keys a GPU run records beside its device: said with the device, never as settings of their own. */
export const GPU_FACTS = ["gpu_name", "cupy", "cucim"];

/** The GPU a run computed on, name and libraries ("NVIDIA H100; CuPy 13.3.0, cuCIM 24.10.0"); null for the CPU, and for a record from before devices. */
export function gpuOf(config: Obj): string | null {
  if (config.device !== "gpu") return null;
  const libraries = [["CuPy", config.cupy], ["cuCIM", config.cucim]].flatMap(([name, v]) => (str(v) ? [`${name} ${str(v)}`] : [])); // prettier-ignore
  return `${str(config.gpu_name) ?? "name not recorded"}${libraries.length ? `; ${libraries.join(", ")}` : ""}`;
}

/** The device row's value: "CPU", "Automatic", or "GPU (NVIDIA H100; …)". */
export function deviceWords(config: Obj): string {
  const device = str(config.device) ?? "";
  const gpu = gpuOf(config);
  return `${DEVICE_WORDS[device as DeviceChoice] ?? device}${gpu ? ` (${gpu})` : ""}`;
}

/** The measures that count objects although Count objects is off (each says "Counts objects" in its help; `cli_objects.counts_objects`). */
const COUNTING = (m: Obj) =>
  m.object_shape === true || m.object_spacing === true || m.point_pattern === true || m.object_homogeneity === true || m.exclude_border_objects === true || (str(m.radial_centre) ?? "off") !== "off" || m.associate_channel != null || m.spheroid_geometry === true;

/** Whether a folder run counted objects: Count objects is on, or a split (a distance, or intensity seeds), a refinement of the
    split's objects (drawn by signal, opened in-plane, trimmed in z) or a measure that counts them is. */
export function countsObjects(m: Obj): boolean {
  const seeded = (str(m.split_seeds) ?? "distance") !== "distance";
  const refined = str(m.split_flood) === "intensity" || (str(m.object_opening) ?? "none") !== "none" || (asFinite(m.z_trim) ?? 0) > 0;
  return m.count_objects === true || (asFinite(m.split_min_distance_um) ?? 0) > 0 || seeded || refined || COUNTING(m);
}

/** The setting and value each splitting option is read under: the split distance by seeds from Shape, the blob size by Blobs, the
    peak height by Bright peaks; the core size and the local threshold margin by objects drawn by Signal. */
const READ_UNDER: Record<string, readonly [string, string]> = {
  split_min_distance_um: ["split_seeds", "distance"],
  seed_sigma_um: ["split_seeds", "log"],
  seed_h: ["split_seeds", "hmax"],
  split_core_fraction: ["split_flood", "intensity"],
  extent_local_otsu_um: ["split_flood", "intensity"],
};

/** A splitting option that the run's seeds, or its way of drawing objects, did not read: never shown as though it set the split.
    A record from before these settings split by distance and drew objects by shape (both "distance"). */
export function unreadSeed(source: Obj, key: string): boolean {
  const reading = READ_UNDER[key.split(".").pop()!];
  return reading !== undefined && (str(source[reading[0]]) ?? "distance") !== reading[1];
}

/** The size limit in voxels (pixels) of a run whose limit in µm³ (µm²) replaced it: only the one applied is listed (r40 L-a). */
export const sizeReplaced = (source: Obj, key: string) => key === "min_size" && ((asFinite(source.min_size_um3) ?? 0) > 0 || (asFinite(source.min_size_um2) ?? 0) > 0);

/** "Split from" of a run that split nothing (no split distance, seeds by shape): it describes no step (r40 NL-D). */
export const splitOff = (source: Obj, key: string) => key === "split_seeds" && (str(source.split_seeds) ?? "distance") === "distance" && !((asFinite(source.split_min_distance_um) ?? 0) > 0);
