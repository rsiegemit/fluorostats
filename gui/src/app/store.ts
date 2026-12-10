// Cross-feature state only. Each feature keeps its private state in its own
// folder; what lives here is read or written by more than one feature.

import { create } from "zustand";
import type { AnalysisId, Axis } from "@/api/types";
import { cssVar, hexToRgb } from "@/lib/color";

/** Colour maps a channel can be shown in; cyan/yellow is the colour-blind-safe pair.
    Magenta is not offered: it is reserved for what an analysis found (--found). Each names
    its token in tokens.css (--lut-*). */
export const CHANNEL_COLORS = {
  green: "--lut-green",
  cyan: "--lut-cyan",
  yellow: "--lut-yellow",
  red: "--lut-red",
  blue: "--lut-blue",
  orange: "--lut-orange",
  violet: "--lut-violet",
  gray: "--lut-gray",
} as const;
export type ChannelColor = keyof typeof CHANNEL_COLORS;

/** A channel colour as CSS (`var(--lut-green)`), for anything the stylesheet paints. */
export const channelCss = (c: ChannelColor) => `var(${CHANNEL_COLORS[c]})`;

/** A channel colour as 0–1 RGB, for what draws pixels itself (the compositor, the 3D shader). */
export const channelRgb = (c: ChannelColor) => hexToRgb(cssVar(CHANNEL_COLORS[c]));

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
  visible: boolean;
  /** What the overlay shows, for the canvas legend, e.g. "Rounded structures (1.5×, ≥ 20 µm)". */
  label?: string;
  /** 0–1; the 2D overlay's opacity (default 1). */
  opacity?: number;
  /** How many structures each z slice cuts through, for the depth chart beside the image. */
  perSlice?: number[];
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

  /** The 3D view's camera as a 3D render takes it (degrees), once the view has moved. */
  camera3d: { elev: number; azim: number } | null;
  setCamera3d: (c: { elev: number; azim: number } | null) => void;
}

/** The colours channels take by place, grey last: it is transmitted light's (and a lone channel's). */
const DEFAULT_COLORS: ChannelColor[] = ["green", "cyan", "yellow", "blue", "red", "orange", "violet", "gray"];

/** The colour a channel is usually shown in, by the name the file gives it: transmitted light grey, then a dye or
    laser line by its colour (far red first, so "Cy5" or "640 nm" is never read as red; a dye's name before a colour
    word, so "SYTOX Green" is green). A digit never touches a matched number ("1488" is no 488). */
const DYE_COLORS: [RegExp, ChannelColor][] = [
  [/bright\s*-?field|\bbf\b|\bdic\b|\bphase\b|\btl\b|transmitted|\btrans\b|\bpmt\b/i, "gray"],
  [/cy\s*5|cy\s*7|alexa ?fluor ?(6[3-9]\d|7\d\d)|af ?(6[3-9]\d|7\d\d)|draq\s*[57]|to-?pro-?3|\bsir\b|sir-|\bapc\b|far[- ]?red|(?<!\d)(6[3-9]\d|7\d\d)(?!\d)/i, "violet"],
  [/dapi|hoechst|nucblue|\bbfp|sytox ?blue|(?<!\d)40[05](?!\d)/i, "blue"],
  [/\bcfp|cerulean|(?<!\d)4[45]\d(?!\d)/i, "cyan"],
  [/\byfp|venus|citrine/i, "yellow"],
  [/gfp|fitc|calcein|sytox ?green|alexa ?fluor ?488|af ?488|(?<!\d)488(?!\d)|\bgreen\b/i, "green"],
  [/rfp|mcherry|tritc|cy\s*3|tdtomato|propidium|\bpi\b|ethd|ethidium|texas red|(?<!\d)(5[5-9]\d|6[0-2]\d)(?!\d)|\bred\b/i, "red"],
  [/orange/i, "orange"],
];

/** Display settings for a stack's `n` channels: a channel the file names in its usual colour (DAPI blue, GFP green,
    Cy5 violet, brightfield grey), every other channel the first colour no channel has or wants, so no colour is used
    twice while one is free; a lone channel grey. */
export function defaultChannels(n: number, names: readonly string[] = []): ChannelDisplay[] {
  const dye = names.map((name) => DYE_COLORS.find(([re]) => re.test(name))?.[1] ?? null);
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
  openStack: (path) => set({ stackPath: path, overlay: null, signal: null, cursor: null, channels: [], index: { z: 0, y: 0, x: 0 }, camera3d: null, compare: [] }),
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

  camera3d: null,
  setCamera3d: (camera3d) => set({ camera3d }),
}));
