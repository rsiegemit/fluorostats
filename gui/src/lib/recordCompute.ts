// What a run's record says in more than one key: where it computed (`backend.record`), which splitting options its
// seeds used, whether it counted objects, and the nucleus diameter its preset was scaled to (kept apart from record.ts, which holds the Record's rules for every analysis).

import { asFinite } from "./format";
import { isObj, str, type Json, type Obj } from "./jsonValues";
import { pyG } from "./windows";

/** The devices a run may compute on (`backend.DEVICES`), by the names Settings gives them. */
const DEVICE_WORDS: Record<string, string> = { auto: "Automatic", cpu: "CPU", gpu: "GPU" };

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
  return `${DEVICE_WORDS[device] ?? device}${gpu ? ` (${gpu})` : ""}`;
}

/** The measures that count objects although Count objects is off (each says "Counts objects" in its help; `cli_objects.counts_objects`). */
const COUNTING = (m: Obj) =>
  m.object_shape === true || m.object_spacing === true || m.point_pattern === true || m.object_homogeneity === true || m.exclude_border_objects === true || (str(m.radial_centre) ?? "off") !== "off" || m.associate_channel != null;

/** Whether a folder run counted objects: Count objects is on, or a split (a distance, or intensity seeds) or a measure that counts them is. */
export function countsObjects(m: Obj): boolean {
  const seeded = (str(m.split_seeds) ?? "distance") !== "distance";
  return m.count_objects === true || (asFinite(m.split_min_distance_um) ?? 0) > 0 || seeded || COUNTING(m);
}

/** The `split_seeds` each splitting option is read under: the split distance by Shape, the blob size by Blobs, the peak height by Bright peaks. */
const SEEDS_READING: Record<string, string> = { split_min_distance_um: "distance", seed_sigma_um: "log", seed_h: "hmax" };

/** A splitting option the run's seeds did not read: never shown as though it set the split. A record from before seeds split by distance. */
export function unreadSeed(source: Obj, key: string): boolean {
  const reader = SEEDS_READING[key.split(".").pop()!];
  return reader !== undefined && (str(source.split_seeds) ?? "distance") !== reader;
}

/** The size limit in voxels (pixels) of a run whose limit in µm³ (µm²) replaced it: only the one applied is listed (r40 L-a). */
export const sizeReplaced = (source: Obj, key: string) => key === "min_size" && ((asFinite(source.min_size_um3) ?? 0) > 0 || (asFinite(source.min_size_um2) ?? 0) > 0);

/** "Split from" of a run that split nothing (no split distance, seeds by shape): it describes no step (r40 NL-D). */
export const splitOff = (source: Obj, key: string) => key === "split_seeds" && (str(source.split_seeds) ?? "distance") === "distance" && !((asFinite(source.split_min_distance_um) ?? 0) > 0);

/** The nucleus diameter a run scaled its preset to (`cli_diameter.resolve`), and how it was obtained: "14.2 µm, estimated
    from the images (the median of 6 files' estimates)", "16 µm, given"; null for a run that recorded none. */
export function diameterWords(config: Obj, describe: (key: string, v: Json) => { value: string }): string | null {
  const said = isObj(config.nucleus_diameter) ? config.nucleus_diameter : null;
  if (typeof said?.diameter_um !== "number") return null;
  const n = isObj(said.estimates_um) ? Object.keys(said.estimates_um).length : 0;
  const how = said.source === "estimated" ? `estimated from the images (the median of ${n} ${n === 1 ? "file's estimate" : "files' estimates"})` : "given";
  return `${describe("nucleus_diameter_um", Number(pyG(said.diameter_um))).value}, ${how}`;
}
