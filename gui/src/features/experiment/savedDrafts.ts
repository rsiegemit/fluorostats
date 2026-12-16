// Experiments being set up, kept by the engine (/api/prefs, a file in FluoroStats's own
// folder) per dataset, so that a reload, a new window or a restart of the app or of
// `fluorostats gui` can continue one. The page's own storage cannot: `fluorostats gui`
// serves on a new port each launch, and a browser keeps storage per port. Nothing is
// restored on its own: the start panel offers to continue (other windows and users of the
// same engine share these, so the choice is the person's).

import { useQuery } from "@tanstack/react-query";
import { loadPrefs, sendPrefs } from "@/lib/host/prefsStorage";
import { freshIds } from "@/app/session";
import { dataFolder } from "./naming";
import type { Draft } from "./draft";

/** The engine's key for every saved draft, as one JSON value. */
export const DRAFTS_KEY = "fluorostats.experimentDrafts";
/** The most datasets whose draft is kept; the oldest goes first. */
export const MAX_SAVED_DRAFTS = 8;
/** How long a draft waits after its last change before it is sent. */
const SAVE_DELAY_MS = 600;

/** One saved draft: the experiment as useExperimentSetup keeps it, and when it was saved. */
interface SavedDraft<K extends { draft: Draft } = { draft: Draft }> {
  savedAt: number;
  kept: K;
}
type SavedDrafts = Record<string, SavedDraft>;

/** The stacks of a draft, every condition's, as the Experiment counts them: a label image is no stack (`stacksSentence`). */
const stackCount = (draft: Draft, unreadable: ReadonlySet<string> = new Set()) => draft.conditions.reduce((n, c) => n + c.stacks.filter((st) => !st.labels && !unreadable.has(st.path)).length, 0);

/** The saved drafts read from the engine's value; none for a missing or corrupt one. */
export function parseDrafts(text: string | null | undefined): SavedDrafts {
  try {
    const value: unknown = JSON.parse(text ?? "{}");
    if (!value || typeof value !== "object" || Array.isArray(value)) return {};
    return Object.fromEntries(Object.entries(value as SavedDrafts).filter(([, d]) => d && typeof d.savedAt === "number" && Array.isArray(d.kept?.draft?.conditions)));
  } catch {
    return {};
  }
}

/** `saved` with `kept` saved under its dataset at `now` (a draft with no stacks removes it), keeping the `MAX_SAVED_DRAFTS` newest. */
export function withDraft(saved: SavedDrafts, kept: { draft: Draft }, now: number): SavedDrafts {
  const folder = dataFolder(kept.draft);
  if (!folder) return saved;
  const rest = Object.entries(saved).filter(([f]) => f !== folder);
  const next = stackCount(kept.draft) > 0 ? [[folder, { savedAt: now, kept }] as const, ...rest] : rest;
  return Object.fromEntries([...next].sort(([, a], [, b]) => b.savedAt - a.savedAt).slice(0, MAX_SAVED_DRAFTS));
}

/** The draft to offer: the one saved for `folder` (the dataset at hand) only; with no dataset at hand, the newest. Never
    one whose folder `isLibrary` says is a library of datasets (Downloads, say); null when none fits. */
export function draftToOffer(saved: SavedDrafts, folder: string | null, isLibrary: (f: string) => boolean = () => false): (SavedDraft & { folder: string }) | null {
  const entries = Object.entries(saved)
    .filter(([f]) => !isLibrary(f))
    .sort(([, a], [, b]) => b.savedAt - a.savedAt);
  const [found, d] = (folder === null ? entries[0] : entries.find(([f]) => f === folder || folder.startsWith(`${f}/`) || f.startsWith(`${folder}/`))) ?? [];
  return found && d ? { ...d, folder: found } : null;
}

/** "4 conditions, 26 stacks"; "5 images" for an analysis of single 2D images (`noun`: `sampleNoun`, r15 quant walk N-L4); the files that
    cannot be read (`unreadable`, by path) are no stacks, as the Experiment's header counts (r35 real-data D-1). */
export function draftSummary(draft: Draft, noun: "stack" | "image" = "stack", unreadable: ReadonlySet<string> = new Set()): string {
  const n = draft.conditions.length;
  const s = stackCount(draft, unreadable);
  return `${n} condition${n === 1 ? "" : "s"}, ${s} ${noun}${s === 1 ? "" : "s"}`;
}

/** A saved draft ready to load: fresh ids, so ids made from now on cannot repeat its own. */
export const restorable = <K extends { draft: Draft }>(d: SavedDraft<K>): K => ({ ...d.kept, draft: freshIds(d.kept.draft) });

let latest: SavedDrafts | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;

/** Save `kept` under its dataset with the engine, shortly after the last change. */
export function saveDraft(kept: { draft: Draft }, now: number = Date.now()): void {
  if (!dataFolder(kept.draft)) return;
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => {
    timer = null;
    void (async () => {
      latest ??= parseDrafts((await loadPrefs())[DRAFTS_KEY]);
      latest = withDraft(latest, kept, now);
      await sendPrefs({ [DRAFTS_KEY]: JSON.stringify(latest) }).catch(() => undefined);
    })();
  }, SAVE_DELAY_MS);
}

/** Forget the draft saved for `draft`'s dataset: it has been run, so no window offers to continue it (a change
    made after the run saves it again). */
export function forgetDraft(draft: Draft): void {
  const folder = dataFolder(draft);
  if (!folder) return;
  if (timer) clearTimeout(timer);
  timer = null;
  void (async () => {
    latest ??= parseDrafts((await loadPrefs())[DRAFTS_KEY]);
    latest = Object.fromEntries(Object.entries(latest).filter(([f]) => f !== folder));
    await sendPrefs({ [DRAFTS_KEY]: JSON.stringify(latest) }).catch(() => undefined);
  })();
}

/** The drafts saved with the engine, read once per screen. */
export function useSavedDrafts() {
  return useQuery({ queryKey: ["savedDrafts"], queryFn: async () => parseDrafts((await loadPrefs())[DRAFTS_KEY]), staleTime: Infinity });
}
