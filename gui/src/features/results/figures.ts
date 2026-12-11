// Figures of a run folder: PNG/PDF pairs grouped by what they show.

import type { RunFile } from "@/api/types";
import { fileStem } from "@/lib/format";
import { humanise, metricInfo } from "@/lib/metrics";

export interface Figure {
  /** Name without extension, relative to the run folder ("figures/Gel A_1_qc"). */
  stem: string;
  title: string;
  /** The PNG shown in the gallery, when there is one. */
  image: RunFile | null;
  /** A PDF of the same figure (vector, for the manuscript). */
  pdf: RunFile | null;
}

export interface FigureGroup {
  id: string;
  title: string;
  description: string;
  figures: Figure[];
}

const GROUPS: { id: string; title: string; description: string; test: (stem: string) => boolean }[] = [
  {
    id: "qc",
    title: "Quality-control overlays",
    description: "Check these before trusting the numbers.",
    test: (s) => /(^|[_/-])qc$/i.test(s) || /(^|\/)qc\//i.test(s),
  },
  {
    id: "3d",
    title: "3D renders",
    description: "",
    test: (s) => /(^|[_/-])3d$/i.test(s) || /(^|\/)render3d\//i.test(s),
  },
  {
    id: "overlay",
    title: "Segmentation overlays",
    description: "",
    test: (s) => /overlay/i.test(s),
  },
  {
    id: "figures",
    title: "Summary figures",
    description: "",
    test: () => true,
  },
];


/** The run's summary figures that draw no single measure, by name (depth_batch.py writes them). */
const SUMMARY_TITLES: Record<string, string> = {
  depth_absolute: "Intensity against depth",
  depth_normalized: "Normalised intensity against depth",
  auc_retention_multiwindow: "Signal retained, window by window",
};

/**
 * A figure's title: a figure of one measure by the measure's name ("fig_auc_normalized_0_100um"
 * → "Normalised AUC, 0–100 µm"), the depth curves by what they show, any other file by its
 * name in words ("figures/Gel A-Gel B_1_2_qc" → "Gel A-Gel B 1 2 qc").
 */
export function figureTitle(stem: string): string {
  const base = stem.split("/").pop() ?? stem;
  const key = base.replace(/^fig_/, "");
  // a plot of one measure by its kind ("live_cov_frac_box", "strip_volume_fraction") is titled by the measure
  const kind = /_(box|bar|strip)$/.exec(key)?.[1] ?? /^(box|bar|strip)_/.exec(key)?.[1];
  const measureKey = key.replace(/_(box|bar|strip)$/, "").replace(/^(box|bar|strip)_/, "");
  // two plots of one measure (a bar chart and a box plot) never share a name: the kind is said
  const of = kind ? `, ${KIND_WORDS[kind]}` : "";
  const measure = metricInfo(measureKey).label;
  const named = SUMMARY_TITLES[key] ?? (measure !== humanise(measureKey) ? measure : null);
  if (named) return `${named}${of}`;
  const liveDead = LIVEDEAD.test(key);
  const words = onceOver((kind ? measureKey : key).replace(LIVEDEAD, "").replace(/_/g, " ").trim());
  return `${words.charAt(0).toUpperCase()}${words.slice(1)}${liveDead ? ", live/dead" : ""}${of}`;
}

/** A plot's kind, as its file name ends or starts ("…_box", "strip_…"), in words. */
const KIND_WORDS: Record<string, string> = { box: "box plot", bar: "bar chart", strip: "dot plot" };

/** A per-stack live/dead figure's ending (`viability_batch`: `<condition>_<label>_livedead`). */
const LIVEDEAD = /_livedead$/i;

/** Words whose opening phrase comes twice running said once: "Day 1 Day 1 Gel A" → "Day 1 Gel A" (a condition before a label that starts with it). */
function onceOver(text: string): string {
  const w = text.split(" ");
  for (let k = Math.floor(w.length / 2); k >= 1; k--) {
    // said once however often it repeats ("Gel A 1 day Gel A 1 day Gel A 1 day 1", from runs before labels dropped it)
    if (w.slice(0, k).join(" ").toLowerCase() === w.slice(k, 2 * k).join(" ").toLowerCase()) return onceOver(w.slice(k).join(" "));
  }
  return text;
}

/** Sample names by figure file stem, from run_config.json's `figure_labels` (stem → stack
 * label, as the run named its figures): "Gel B_1.5_dextran_2" → "Gel B 1.5 % dextran 2". A
 * label that does not name its condition gets it in front ("S1" in Gel A → "Gel A S1").
 * Runs that did not record `figure_labels` get none: their figures keep their stems. */
export function sampleNames(config: Record<string, unknown> | null | undefined): Map<string, string> {
  type Loose = { name?: unknown; stacks?: unknown; label?: unknown } | null | undefined;
  const labels = config?.figure_labels;
  if (!labels || typeof labels !== "object") return new Map();
  const resolved = config?.resolved as { groups?: unknown } | null | undefined;
  const groups: Loose[] = Array.isArray(resolved?.groups) ? (resolved.groups as Loose[]) : [];
  const groupOf = new Map<string, string>();
  for (const g of groups) {
    const stacks: Loose[] = Array.isArray(g?.stacks) ? (g.stacks as Loose[]) : [];
    for (const st of stacks) if (typeof st?.label === "string" && typeof g?.name === "string") groupOf.set(st.label, g.name);
  }
  const named = Object.entries(labels).filter((e): e is [string, string] => typeof e[1] === "string" && e[1] !== "");
  return new Map(
    named.map(([stem, label]) => {
      const group = groupOf.get(label) ?? "";
      return [stem, !group || label.toLowerCase().includes(group.toLowerCase()) ? label : `${group} ${label}`];
    }),
  );
}

const SUFFIX: Record<string, { re: RegExp; what: string }> = {
  qc: { re: /[_-]qc$/i, what: "quality check" },
  "3d": { re: /[_-]3d$/i, what: "3D" },
};

/** A per-stack figure's caption: the sample's name and what it shows ("Gel A S1, quality check"). */
export function figureCaption(stem: string, groupId: string, names: ReadonlyMap<string, string>): string {
  const base = stem.split("/").pop() ?? stem;
  if (groupId === "overlay") return overlayCaption(stem);
  const suffix = SUFFIX[groupId];
  const key = suffix ? base.replace(suffix.re, "") : base;
  const name = names.get(key);
  if (!name) return figureTitle(stem);
  return suffix ? `${name}, ${suffix.what}` : name;
}

/** A segmentation overlay (`overlays/<condition>/<file>_overlay`, the run's input folders mirrored) by its condition and
    sample, the condition once: "Tube A · 1", "Gel A 2"; an overlay outside a condition folder by its sample. */
function overlayCaption(stem: string): string {
  const parts = stem.split("/");
  // "s1.ome_overlay": the sample is the file without its format, ".ome" too
  const sample = (parts.pop() ?? stem).replace(/[_-]overlay$/i, "").replace(/\.ome$/i, "").replace(/_/g, " ");
  const condition = parts.length > 1 ? parts[parts.length - 1]! : null;
  if (!condition || sample.toLowerCase().startsWith(condition.toLowerCase())) return sample;
  return `${condition} · ${sample}`;
}

/** A caption on the contact sheet, under its group's title: without the ", quality check" the title already says. */
export const sheetCaption = (title: string) => title.replace(/, (quality check|3D)$/, "");

/** PNGs and PDFs paired by name, sorted naturally, grouped; empty groups dropped.
 * `names` (from `sampleNames`) captions per-stack figures with the sample's name. */
export function groupFigures(files: readonly RunFile[], names: ReadonlyMap<string, string> = new Map()): FigureGroup[] {
  const byStem = new Map<string, Figure>();
  for (const f of files) {
    if (f.kind !== "image" && f.kind !== "pdf") continue;
    const stem = fileStem(f.name);
    const fig = byStem.get(stem) ?? { stem, title: figureTitle(stem), image: null, pdf: null };
    byStem.set(stem, f.kind === "pdf" ? { ...fig, pdf: f } : { ...fig, image: fig.image ?? f });
  }
  const all = [...byStem.values()].sort((a, b) => a.stem.localeCompare(b.stem, undefined, { numeric: true }));
  const taken = new Set<string>();
  return GROUPS.map((g) => {
    const figures = all
      .filter((f) => !taken.has(f.stem) && g.test(f.stem))
      .map((f) => ({ ...f, title: figureCaption(f.stem, g.id, names) }));
    figures.forEach((f) => taken.add(f.stem));
    return { id: g.id, title: g.title, description: g.description, figures };
  }).filter((g) => g.figures.length > 0);
}

/** Lightbox navigation over the figures that have an image, wrapping. */
export function neighbour(count: number, index: number, delta: 1 | -1): number {
  return count === 0 ? -1 : (index + delta + count) % count;
}
