// Cross-feature state only. Each feature keeps its private state in its own
// folder; what lives here is read or written by more than one feature.

import { create } from "zustand";
import type { AnalysisId, Axis } from "@/api/types";
import type { ChannelColor } from "@/lib/color";
import { dyeColor } from "@/lib/dyeColors";

export interface ChannelDisplay {
  visible: boolean;
  color: ChannelColor;
  /** Contrast window on the 0–255 display bytes the server sends. */
  min: number;
  max: number;
  gamma: number;
}

export type ViewMode = "slice" | "ortho" | "3d";

export interface Overlay {
  previewId: string;
  analysis: AnalysisId;
  /** Stack pixels per overlay pixel in Y and X (domains run on a pooled grid). */
  scale: number;
  /** The overlay's own grid, (z, y, x) planes: the preview it came from may be of an earlier reading of the stack. */
  shape: [number, number, number];
  visible: boolean;
  /** What the overlay shows, for the canvas legend, e.g. "Bright regions (1.5×, ≥ 20 µm)". */
  label?: string;
  /** 0–1; the 2D overlay's opacity (default 1). */
  opacity?: number;
  /** How many structures each z slice cuts through, for the depth chart beside the image. */
  perSlice?: number[];
  /** How many objects the preview counted (0: none, though its analysis can count them; absent: its analysis counts none), which the overlay can show one by one. */
  objects?: number;
  /** The preview measured a central region of the stack only: its objects are not the whole stack's label image. */
  partial?: boolean;
  /** What the outlines show when the preview counted objects: everything found in one ink, or each object in its own (default). */
  show?: "found" | "objects";
}

export interface Cursor {
  x: number;
  y: number;
  z: number;
  value: number | null;
}

/** An analysis set up in Analyze and handed to Experiment to run on many stacks. */
export interface PendingRun {
  analysis: AnalysisId;
  settings: Record<string, unknown>;
  stackPath: string | null;
  /** Whether a setting differs from the stack's own: only then is the experiment said to be tuned in Explore. */
  changed?: boolean;
}

/** The most stacks shown side by side. */
export const COMPARE_MAX = 4;

/**
 * The stacks compared side by side after `path` is ⌘-clicked: the open stack first, then
 * the others in the rail's (natural) order, whatever order they were chosen in; clicking one
 * already there takes it out. Never more than COMPARE_MAX, and the open stack stays.
 */
export function toggleCompared(compare: readonly string[], open: string, path: string): string[] {
  const current = compare.length ? [...compare] : [open];
  if (path === open) return current;
  if (current.includes(path)) return current.filter((p) => p !== path);
  if (current.length >= COMPARE_MAX) return current;
  const [first, ...rest] = current;
  return [first!, ...[...rest, path].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))];
}

interface AppState {
  stackPath: string | null;
  openStack: (path: string | null) => void;
  /** The stacks shown side by side, the open one first; fewer than two shows the open stack alone. */
  compare: string[];
  setCompare: (paths: string[]) => void;
  /** The folder the library is showing: the project context when no stack is open. */
  folderPath: string | null;
  setFolderPath: (path: string | null) => void;
  /** The path the system handed over that is being read to open, until it is open or refused (OpeningNotice says when it takes long). */
  opening: string | null;
  setOpening: (path: string | null) => void;
  /** Why a dataset opened past its first stack, said where the stack's place in its folder is shown (a stack opened on its own has none). */
  startNote: { stack: string; text: string } | null;
  setStartNote: (note: { stack: string; text: string } | null) => void;

  viewMode: ViewMode;
  setViewMode: (m: ViewMode) => void;
  axis: Axis;
  setAxis: (a: Axis) => void;
  /** Current plane index along each axis. */
  index: Record<Axis, number>;
  setIndex: (axis: Axis, i: number) => void;

  /** Display settings per channel of the open stack. */
  channels: ChannelDisplay[];
  setChannels: (c: ChannelDisplay[]) => void;
  updateChannel: (i: number, patch: Partial<ChannelDisplay>) => void;

  overlay: Overlay | null;
  setOverlay: (o: Overlay | null) => void;

  /** A depth preview's signal per z slice (top first), drawn in the depth column; null without one. */
  signal: number[] | null;
  setSignal: (s: number[] | null) => void;

  cursor: Cursor | null;
  setCursor: (c: Cursor | null) => void;

  pendingRun: PendingRun | null;
  setPendingRun: (r: PendingRun | null) => void;
  /** Set up the experiment was chosen in Explore: an empty experiment fills from the dataset at hand on arrival, once. */
  fillOnArrival: boolean;
  setFillOnArrival: (on: boolean) => void;

  /** The 3D view's camera as a 3D render takes it (degrees), once the view has moved. */
  camera3d: { elev: number; azim: number } | null;
  setCamera3d: (c: { elev: number; azim: number } | null) => void;
}

/** The colours channels take by place, grey last: it is transmitted light's (and a lone channel's). */
const DEFAULT_COLORS: ChannelColor[] = ["green", "cyan", "yellow", "blue", "red", "orange", "violet", "gray"];

/** Display settings for a stack's `n` channels: a channel the file names in its usual colour (`dyeColor`: DAPI blue,
    GFP green, Cy5 violet, brightfield grey), every other channel the first colour no channel has or wants, so no
    colour is used twice while one is free; a lone channel grey. */
export function defaultChannels(n: number, names: readonly string[] = []): ChannelDisplay[] {
  const dye = names.map(dyeColor);
  const colors: ChannelColor[] = [];
  for (let i = 0; i < n; i++) {
    const own = dye[i];
    const wanted = dye.slice(i + 1);
    const unused = DEFAULT_COLORS.filter((c) => !colors.includes(c));
    const free = unused.filter((c) => !wanted.includes(c));
    colors.push(own && !colors.includes(own) ? own : (free[0] ?? unused[0] ?? DEFAULT_COLORS[i % DEFAULT_COLORS.length]!));
  }
  return colors.map((color) => ({ visible: true, color: n === 1 ? "gray" : color, min: 0, max: 255, gamma: 1 }));
}

export const useApp = create<AppState>((set) => ({
  stackPath: null,
  folderPath: null,
  setFolderPath: (folderPath) => set({ folderPath }),
  opening: null,
  setOpening: (opening) => set({ opening }),
  startNote: null,
  setStartNote: (startNote) => set({ startNote }),
  // the stack open already (its tile clicked again): its view is kept, as the viewer sets channels only when a stack is read
  openStack: (path) => set((s) => (s.stackPath === path ? { compare: [] } : { stackPath: path, overlay: null, signal: null, cursor: null, channels: [], index: { z: 0, y: 0, x: 0 }, camera3d: null, compare: [] })),
  compare: [],
  setCompare: (compare) => set({ compare }),

  viewMode: "slice",
  setViewMode: (viewMode) => set({ viewMode }),
  axis: "z",
  setAxis: (axis) => set({ axis }),
  index: { z: 0, y: 0, x: 0 },
  setIndex: (axis, i) => set((s) => ({ index: { ...s.index, [axis]: i } })),

  channels: [],
  setChannels: (channels) => set({ channels }),
  updateChannel: (i, patch) =>
    set((s) => ({ channels: s.channels.map((c, j) => (j === i ? { ...c, ...patch } : c)) })),

  overlay: null,
  setOverlay: (overlay) => set({ overlay }),
  signal: null,
  setSignal: (signal) => set({ signal }),

  cursor: null,
  setCursor: (cursor) => set({ cursor }),

  pendingRun: null,
  setPendingRun: (pendingRun) => set({ pendingRun }),
  fillOnArrival: false,
  setFillOnArrival: (fillOnArrival) => set({ fillOnArrival }),

  camera3d: null,
  setCamera3d: (camera3d) => set({ camera3d }),
}));
