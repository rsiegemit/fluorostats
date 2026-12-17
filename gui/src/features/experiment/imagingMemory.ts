// What Run was told about a data folder's time-lapses and missing pixel sizes, remembered per
// folder in this browser (a convenience: blocked storage just asks again). An answer holds while
// the files it was given for are the same ones; other files are asked about again.

import { safeLocalStorage } from "@/lib/storage";

/** How a folder's time-lapses are measured: one time point, the maximum over time, each time point as a sample, or
    (an experiment) each time point as a condition of its own. */
export type TimeAnswer = "first" | "max" | "each" | "conditions";
/** The pixel size and z-step given for a folder's files that record none (µm, as typed), or "pixels": measure in pixels,
    beside any size given before (`pixels` true: the sizes kept, the rest asked no more). */
export type SizeAnswer = { pixel_size_um?: string; z_step_um?: string; pixels?: true } | "pixels";

export interface FolderAnswers {
  /** The files the time answer was given for (their paths, sorted, joined). */
  timeFiles?: string;
  time?: TimeAnswer;
  sizeFiles?: string;
  size?: SizeAnswer;
  /** Whether a size answer was given while settings in µm were set (`useImagingAsk` asks a "pixels" one again otherwise). */
  sizeUm?: boolean;
}

const KEY = "fluorostats.imagingAnswers";

/** The files an answer stands for, as one comparable string. */
export const filesKey = (paths: readonly string[]) => [...paths].sort().join("\n");

function readAll(): Record<string, FolderAnswers> {
  try {
    const raw = safeLocalStorage()?.getItem(KEY);
    const all: unknown = raw ? JSON.parse(raw) : {};
    return all && typeof all === "object" && !Array.isArray(all) ? (all as Record<string, FolderAnswers>) : {};
  } catch {
    return {};
  }
}

/** What was answered for `folder` (nothing for none, or where storage is blocked). */
export const folderAnswers = (folder: string | null): FolderAnswers => (folder ? (readAll()[folder] ?? {}) : {});

/** Remember `answers` for `folder`, beside what was answered before. */
export function rememberAnswers(folder: string | null, answers: FolderAnswers): void {
  if (!folder) return;
  try {
    const all = readAll();
    safeLocalStorage()?.setItem(KEY, JSON.stringify({ ...all, [folder]: { ...all[folder], ...answers } }));
  } catch {
    /* storage blocked or full: the question is asked again next time */
  }
}

/** The z-step answered for each file that records none (µm, by path), from every folder's remembered size answer: what a
    run of that file takes without asking again, so its depth windows are fitted at that z-step too (r40 F2b). */
export function rememberedZSteps(): ReadonlyMap<string, number> {
  return new Map(
    Object.values(readAll()).flatMap((a) => {
      const z = a.size && a.size !== "pixels" ? Number(a.size.z_step_um) : NaN;
      return z > 0 && a.sizeFiles ? a.sizeFiles.split("\n").map((p) => [p, z] as const) : [];
    }),
  );
}
