// What the Recent screen lists: the folders of the stacks opened last, then the datasets
// recent runs read that none of those folders is part of. Newest first, never more than six.

import type { Job } from "@/api/types";
import { dirname } from "@/lib/format";
import { datasetName, isAnalysisKind } from "@/lib/runName";
import { recentFolders } from "./stackModel";

export const CARDS_SHOWN = 6;

export interface RecentCard {
  path: string;
  name: string;
  /** The dataset a condition folder belongs to ("Dextran study"), or null. */
  context: string | null;
  /** Its stacks opened before, newest first. */
  opened: string[];
}

const within = (a: string, b: string) => a === b || a.startsWith(`${b}/`);

/** The cards, newest first: folders of `recent` stacks, then datasets of analysis `jobs` (newest first) not already shown. */
export function recentCards(recent: readonly string[], jobs: readonly Job[]): RecentCard[] {
  const folders: RecentCard[] = recentFolders(recent).map((f) => ({
    path: f.path,
    name: f.name,
    context: dirname(f.path) !== f.path ? datasetName(dirname(f.path)) : null,
    opened: f.stacks,
  }));
  const sources = jobs.flatMap((j) => (isAnalysisKind(j.kind) && j.source ? [j.source] : []));
  const datasets = [...new Set(sources)]
    .filter((src) => !folders.some((f) => within(f.path, src) || within(src, f.path)))
    .map((src) => ({ path: src, name: datasetName(src), context: null, opened: [] }));
  return [...folders, ...datasets].slice(0, CARDS_SHOWN);
}
