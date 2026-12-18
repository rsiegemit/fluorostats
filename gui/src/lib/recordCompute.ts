// What a run's record says in more than one key: where it computed (`backend.record`), which splitting options its
// seeds used, and whether it counted objects (kept apart from record.ts, which holds the Record's rules for every analysis).

import type { DeviceChoice } from "@/api/client";
import { asFinite } from "./format";
import { settingLabelOf } from "./flagWords";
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

/** The measures that count objects although Count objects is off (each says "Counts objects" in its help; `cli_objects.counts_objects`), by setting. */
const COUNTING: readonly (readonly [string, (m: Obj) => boolean])[] = [
  ["object_shape", (m) => m.object_shape === true],
  ["object_spacing", (m) => m.object_spacing === true],
  ["point_pattern", (m) => m.point_pattern === true],
  ["object_homogeneity", (m) => m.object_homogeneity === true],
  ["exclude_border_objects", (m) => m.exclude_border_objects === true],
  ["radial_centre", (m) => (str(m.radial_centre) ?? "off") !== "off"],
  ["associate_channel", (m) => m.associate_channel != null],
  ["spheroid_geometry", (m) => m.spheroid_geometry === true],
];

/** The setting that counted the objects with Count objects off, by key: the split before the measures that count them (intensity seeds
    when it split by them, else its distance, which seeds ignore: the Record lists only the one read), then a refinement of the split's
    objects (drawn by signal, opened in-plane, trimmed in z); null when none did. */
export function countedBy(m: Obj): string | null {
  if ((str(m.split_seeds) ?? "distance") !== "distance") return "split_seeds";
  if ((asFinite(m.split_min_distance_um) ?? 0) > 0) return "split_min_distance_um";
  if (str(m.split_flood) === "intensity") return "split_flood";
  if ((str(m.object_opening) ?? "none") !== "none") return "object_opening";
  if ((asFinite(m.z_trim) ?? 0) > 0) return "z_trim";
  return COUNTING.find(([, counts]) => counts(m))?.[0] ?? null;
}

/** Whether a folder run counted objects: Count objects is on, or a split (a distance, or intensity seeds), a refinement of its objects
    or a measure that counts them is. */
export const countsObjects = (m: Obj): boolean => m.count_objects === true || countedBy(m) !== null;

/** What Count objects reads when it is off but another setting counted the objects: "On (turned on by Split from)", by that setting's row label. */
export function countedWords(m: Obj, rows: readonly { key: string; label: string }[]): string {
  const by = countedBy(m) ?? "";
  return `On (turned on by ${rows.find((r) => r.key === by)?.label ?? settingLabelOf(by)})`;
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

/** The other unit of a size, when this one is not the one that applied, so a size is one row, as the form shows it: the size limit
    in voxels (pixels) of a run whose limit in µm³ (µm²) replaced it ; the background radius in pixels of a run whose
    radius was in µm or off, and the one in µm of a run whose radius was in pixels (the radius when on, Off when off). */
export function sizeReplaced(source: Obj, key: string): boolean {
  const set = (k: string) => (asFinite(source[k]) ?? 0) > 0;
  if (key === "min_size") return set("min_size_um3") || set("min_size_um2");
  // off in pixels too: the µm row says Off, where a record has one (an older one has the pixel row alone)
  if (key === "bg_radius") return set("bg_radius_um") || (!set("bg_radius") && source.bg_radius_um !== undefined);
  return key === "bg_radius_um" && !set("bg_radius_um") && set("bg_radius");
}

/** A size limit in µm³ (µm²) a run left at 0: the Record's row for the voxel (pixel) limit says it, so there is no second row for it. */
export const sizeLimitUnused = (source: Obj, key: string) => (key === "min_size_um3" || key === "min_size_um2") && !((asFinite(source[key]) ?? 0) > 0);

/** "Split from" of a run that split nothing (no split distance, seeds by shape): it describes no step. */
export const splitOff = (source: Obj, key: string) => key === "split_seeds" && (str(source.split_seeds) ?? "distance") === "distance" && !((asFinite(source.split_min_distance_um) ?? 0) > 0);
