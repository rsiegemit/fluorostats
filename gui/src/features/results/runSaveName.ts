// The name a run's saves carry: its title, as its header shows it, never its folder's name, which for a run kept in the
// app's runs folder is "output" for every run (r14 desktop X18).

import { createContext, useContext } from "react";
import type { Job, Run } from "@/api/types";
import { runHeading } from "@/features/jobs/runLabel";
import { basename } from "@/lib/format";

/** A run's one shown name: its job's heading, else the title its record holds, else its folder's name. */
export function shownRunTitle(job: Job | null, run: Run | null, path: string, kindLabel: (kind: string) => string): string {
  const resolved = (run?.config?.resolved as { title?: unknown } | undefined)?.title;
  return job ? runHeading(job, kindLabel(job.kind)) : (typeof resolved === "string" && resolved) || basename(path);
}

/** The open run's shown name, which every save inside its view is named after; "" outside a run's view. */
export const RunSaveName = createContext("");

/** The open run's name for saves; `path`'s folder name outside a run's view (or none without a path). */
export function useRunSaveName(path = ""): string {
  return useContext(RunSaveName) || (path && basename(path));
}

/** A name a file can carry: a slash or colon would start a folder, or be refused. */
const safe = (name: string) => name.replace(/[\\/:]/g, "-");

/** `name` saved as part of run `runName`: "Gel run — Per stack.csv"; `name` alone when there is no run. */
export const inRun = (runName: string, name: string) => (runName ? `${safe(runName)} — ${name}` : name);

/** The .zip a run saves as: named after the run, so two runs' saves never collide (r14 desktop X18); the server names the
    folder inside it the same (`/run/zip?name=`, r15 desktop X18), so a character it would replace is replaced here too. */
export const zipName = (runName: string) => `${runName.replace(/[\\/:*?"<>|]/g, "-")}.zip`;

/** The name one of a run's files saves as: the run's name, then the file as the menu names it, then its own extension
    ("Gel run — Per stack.csv"), never the machine name (auc_per_stack.csv) out of its run (r13 desktop X3). */
export function exportName(runName: string, label: string, file: string): string {
  const ext = /\.[^.]+$/.exec(file)?.[0] ?? "";
  return inRun(runName, `${safe(label)}${ext}`);
}
