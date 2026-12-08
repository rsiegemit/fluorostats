// Default names: the experiment title, where results go, where it is saved.

import { dirname } from "@/lib/format";
import type { Draft } from "./model";

const pad = (n: number) => String(n).padStart(2, "0");

/** "2026-12-08": unambiguous in every lab's locale. */
export const isoDate = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** "Dye penetration with depth, 2026-12-08". */
export const defaultTitle = (analysisTitle: string, d: Date) => `${analysisTitle}, ${isoDate(d)}`;

/** Four lower-case letters or digits, so two runs started in the same second still differ. */
export const shortSuffix = (random: () => number = Math.random) =>
  Array.from({ length: 4 }, () => "abcdefghijklmnopqrstuvwxyz0123456789"[Math.floor(random() * 36) % 36]).join("");

/**
 * The results folder made inside a chosen folder: "FluoroStats depth 2026-12-08 143207 k3f9".
 * Unique per run; the server still picks a free sibling if it exists, and the
 * job's own output_dir is the folder actually used.
 */
export const outputFolderName = (kind: string, d: Date, suffix: string = shortSuffix()) =>
  `FluoroStats ${kind} ${isoDate(d)} ${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())} ${suffix}`;

export const joinPath = (folder: string, name: string) => `${folder.replace(/[\\/]+$/, "")}/${name}`;

/** The deepest folder that holds every path, or null for none. */
export function commonFolder(paths: string[]): string | null {
  if (!paths.length) return null;
  const parts = paths.map((p) => dirname(p).split("/"));
  const first = parts[0]!;
  let n = first.length;
  for (const p of parts.slice(1)) {
    let i = 0;
    while (i < n && i < p.length && p[i] === first[i]) i += 1;
    n = i;
  }
  const out = first.slice(0, n).join("/");
  return out || "/";
}

/** The folder an experiment belongs in: where it was filled from, else where its stacks are. */
export function dataFolder(draft: Draft): string | null {
  return draft.folder ?? commonFolder(draft.conditions.flatMap((c) => [...c.stacks.map((s) => s.path), ...c.blanks]));
}

export const SAVE_NAME = "fluorostats experiment.json";

export function defaultSavePath(draft: Draft, fallback: string | null): string | null {
  const folder = dataFolder(draft) ?? fallback;
  return folder ? joinPath(folder, SAVE_NAME) : null;
}
