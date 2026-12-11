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

/**
 * The cards with each folder of opened stacks shown as its dataset (`datasets`, by folder: the engine's rule, as the
 * window's title names it), never a dataset's condition folders one by one: one card per dataset, its stacks opened
 * newest first. A folder whose dataset is not known yet stays as it is.
 */
export function byDataset(cards: readonly RecentCard[], datasets: ReadonlyMap<string, string>): RecentCard[] {
  const out: RecentCard[] = [];
  for (const card of cards) {
    const dataset = datasets.get(card.path);
    const shown = dataset && dataset !== card.path ? { path: dataset, name: datasetName(dataset), context: null, opened: card.opened } : card;
    const at = out.findIndex((c) => c.path === shown.path);
    if (at < 0) out.push(shown);
    else out[at] = { ...out[at]!, opened: [...out[at]!.opened, ...shown.opened] };
  }
  return out;
}

/**
 * Open Recent's datasets: those `opened` as such first, by their own name; then the other
 * `cards` not inside one. A card inside a dataset an analysis ran on is listed as that
 * dataset (older builds recorded its condition folders), and each path once.
 */
export function menuDatasets(opened: readonly string[], cards: readonly RecentCard[], jobs: readonly Job[]): { path: string; label: string }[] {
  const known = [...opened, ...jobs.flatMap((j) => (isAnalysisKind(j.kind) && j.source ? [j.source] : []))];
  const datasetOf = (p: string) => known.find((d) => p !== d && (within(p, d) || p.startsWith(`${d}\\`)));
  const listed = [
    ...opened.map((path) => ({ path, label: datasetName(path) })),
    ...cards.map((c) => {
      const root = datasetOf(c.path);
      return root ? { path: root, label: datasetName(root) } : { path: c.path, label: c.context ? `${c.name} — ${c.context}` : c.name };
    }),
  ];
  return listed.filter((d, i) => listed.findIndex((e) => e.path === d.path) === i);
}
