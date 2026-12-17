// What a run's record says about where it computed (`backend.record`) and about the splitting options its seeds used
// (kept apart from record.ts, which holds the Record's rules for every analysis).

import { str, type Obj } from "./jsonValues";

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

/** The `split_seeds` each splitting option is read under: the split distance by Shape, the blob size by Blobs, the peak height by Bright peaks. */
const SEEDS_READING: Record<string, string> = { split_min_distance_um: "distance", seed_sigma_um: "log", seed_h: "hmax" };

/** A splitting option the run's seeds did not read: never shown as though it set the split. A record from before seeds split by distance. */
export function unreadSeed(source: Obj, key: string): boolean {
  const reader = SEEDS_READING[key.split(".").pop()!];
  return reader !== undefined && (str(source.split_seeds) ?? "distance") !== reader;
}
