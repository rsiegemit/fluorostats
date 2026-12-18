// Figures of a run folder: PNG/PDF pairs grouped by what they show.

import type { RunFile } from "@/api/types";
import { fileStem, listed } from "@/lib/format";
import { humanise, metricInfo } from "@/lib/metrics";

export interface Figure {
  /** Name without extension, relative to the run folder ("figures/Gel A_1_qc"). */
  stem: string;
  title: string;
  /** The PNG shown in the gallery, when there is one. */
  image: RunFile | null;
  /** A PDF of the same figure (vector, for the manuscript). */
  pdf: RunFile | null;
  /** The condition a per-stack figure is of (its folder, or the run's condition its name starts with), else null. */
  condition?: string | null;
  /** Its name under its condition's head in the list: the caption without the condition (an overlay's file name). */
  short?: string;
}

export interface FigureGroup {
  id: string;
  title: string;
  description: string;
  figures: Figure[];
}

/** A file stem's last part, its name in its folder. */
const baseOf = (stem: string) => stem.split("/").pop() ?? stem;

/**
 * A figure of one stack (a sample's image the run wrote, never a chart of the run's measures): one the run named after a
 * sample (`figure_labels`), or a per-stack live/dead image. Listed after the charts, by condition (aes 16, ud R19).
 */
const perStack = (stem: string, names: ReadonlyMap<string, string>) => names.has(baseOf(stem)) || LIVEDEAD.test(baseOf(stem));

const GROUPS: { id: string; title: string; description: string; test: (stem: string, names: ReadonlyMap<string, string>) => boolean }[] = [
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
    id: "stack",
    title: "Per-stack images",
    description: "",
    test: perStack,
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
  auc_retention_multiwindow: "Fraction retained per window",
  // a scoring run's figure (cli_methods.VALIDATE_FIGURE), never its file name "Scores f1" (design r5 R5-3)
  scores_f1: "F1 per image",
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
  const named = SUMMARY_TITLES[key] ?? (kind || measure !== humanise(measureKey) ? measure : null); // a plotted column the catalog lacks, in words (r15 quant walk N-L6)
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
  // a stack's image under "Per-stack images" by its sample's name alone, the kind said by the group's title
  if (groupId === "stack") return names.get(base) ?? figureTitle(stem).replace(/, live\/dead$/, "");
  const suffix = SUFFIX[groupId];
  const key = suffix ? base.replace(suffix.re, "") : base;
  const name = names.get(key);
  if (!name) return figureTitle(stem);
  return suffix ? `${name}, ${suffix.what}` : name;
}

/** A segmentation overlay (`overlays/<condition>/<file>_overlay`, the run's input folders mirrored) by its condition and
    sample, the condition once: "Tube A · 1", "Gel A 2"; an overlay outside a condition folder by its sample. */
function overlayCaption(stem: string): string {
  const { condition, file } = overlayParts(stem);
  if (!condition || file.toLowerCase().startsWith(condition.toLowerCase())) return file;
  return `${condition} · ${file}`;
}

/** An overlay's condition folder (null outside one) and its sample's file name as written, without "_overlay" and its format (".ome" too). */
function overlayParts(stem: string): { condition: string | null; file: string } {
  const parts = stem.split("/");
  const file = (parts.pop() ?? stem).replace(/[_-]overlay$/i, "").replace(/\.ome$/i, "");
  return { condition: parts.length > 1 ? parts[parts.length - 1]! : null, file };
}

/** A caption on the contact sheet, under its group's title: without the ", quality check" the title already says. */
export const sheetCaption = (title: string) => title.replace(/, (quality check|3D)$/, "");

/** Characters a file name cannot hold on some system (a folder's slash, Windows' reserved ones). */
const UNSAFE_IN_NAME = /[\\/:*?"<>|]/g;

/** The name to save a figure's file as: its shown title with the file's own extension ("Absolute AUC, 0–40 µm.png"); the file's name when it has no title. */
export function savedName(title: string, file: string): string {
  const name = file.split("/").pop() ?? file;
  const dot = name.lastIndexOf(".");
  const shown = title.replace(UNSAFE_IN_NAME, "-").trim();
  return shown && dot > 0 ? `${shown}${name.slice(dot)}` : name;
}

/** The list's order: the summary figures first, as the board reads, then each kind of per-stack image. */
const LIST_ORDER = ["figures", "qc", "3d", "overlay", "stack"];

/** What orders the list: the board's measures (columns, in its order) and the run's conditions, in its order. */
export interface FigureOrder {
  measures?: readonly string[];
  conditions?: readonly string[];
}

const natural = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true });

/** The measure a summary figure draws, by its file name ("fig_auc_normalized_0_100um" → "auc_normalized_0_100um"). */
const drawnMeasure = (stem: string) =>
  (stem.split("/").pop() ?? stem)
    .replace(/^fig_/, "")
    .replace(/_(box|bar|strip)$/, "")
    .replace(/^(box|bar|strip)_/, "");

/** The run's condition a caption starts with (the longest that does), and the caption after it. */
function conditionOf(caption: string, conditions: readonly string[]): { condition: string | null; short: string } {
  const lower = caption.toLowerCase();
  const found = [...conditions]
    .sort((a, b) => b.length - a.length)
    .find((c) => c && lower.startsWith(c.toLowerCase()) && !/[\p{L}\p{N}]/u.test(caption.charAt(c.length)));
  const short = found ? caption.slice(found.length).replace(/^[\s·_-]+/, "") : "";
  return found && short ? { condition: found, short } : { condition: null, short: caption };
}

/** A figure's condition and its name under it. */
function placed(f: Figure, groupId: string, conditions: readonly string[]): Figure {
  if (groupId === "overlay") {
    const { condition, file } = overlayParts(f.stem);
    return { ...f, condition, short: file };
  }
  if (groupId === "figures") return { ...f, condition: null, short: sheetCaption(f.title) };
  return { ...f, ...conditionOf(sheetCaption(f.title), conditions) };
}

/**
 * PNGs and PDFs paired by name and grouped; empty groups dropped. `names` (from `sampleNames`) captions per-stack
 * figures with the sample's name. The summary figures lead, in the board's order (`order.measures`), any other after;
 * the per-stack images follow, by the run's condition order (`order.conditions`), then naturally by name ("s 1" before
 * "s 1_2", "3" before "3 better").
 */
export function groupFigures(files: readonly RunFile[], names: ReadonlyMap<string, string> = new Map(), order: FigureOrder = {}): FigureGroup[] {
  const byStem = new Map<string, Figure>();
  for (const f of files) {
    if (f.kind !== "image" && f.kind !== "pdf") continue;
    const stem = fileStem(f.name);
    const fig = byStem.get(stem) ?? { stem, title: figureTitle(stem), image: null, pdf: null };
    byStem.set(stem, f.kind === "pdf" ? { ...fig, pdf: f } : { ...fig, image: fig.image ?? f });
  }
  const all = [...byStem.values()].sort((a, b) => natural(a.stem, b.stem));
  const conditions = order.conditions ?? [];
  const measures = order.measures ?? [];
  const rank = (index: number) => (index < 0 ? Infinity : index);
  const measureRank = (f: Figure) => rank(measures.indexOf(drawnMeasure(f.stem)));
  const conditionRank = (f: Figure) => rank(f.condition ? conditions.indexOf(f.condition) : -1);
  const taken = new Set<string>();
  const groups = GROUPS.map((g) => {
    const figures = all
      .filter((f) => !taken.has(f.stem) && g.test(f.stem, names))
      .map((f) => placed({ ...f, title: figureCaption(f.stem, g.id, names) }, g.id, conditions));
    figures.forEach((f) => taken.add(f.stem));
    const sorted =
      g.id === "figures"
        ? figures.map((f, i) => ({ f, i })).sort((a, b) => measureRank(a.f) - measureRank(b.f) || a.i - b.i).map(({ f }) => f)
        : [...figures].sort((a, b) => conditionRank(a) - conditionRank(b) || natural(a.condition ?? "", b.condition ?? "") || natural(a.short ?? a.title, b.short ?? b.title));
    return { id: g.id, title: g.title, description: g.description, figures: sorted };
  }).filter((g) => g.figures.length > 0);
  return [...groups].sort((a, b) => LIST_ORDER.indexOf(a.id) - LIST_ORDER.indexOf(b.id));
}

/** What the Figures tab says of the measures switched on for the run that it drew no figure of (the run plots its own
    measures only): their names, and where they are charted; "" when every one has a figure, or the run drew none at all
    (r15 quant walk S13). */
export function unplottedNote(switchedOn: readonly { column: string; label: string }[], files: readonly RunFile[]): string {
  const stems = files.map((f) => fileStem(f.name.split("/").pop() ?? f.name));
  const missing = stems.length ? switchedOn.filter((m) => !stems.some((s) => s === m.column || s.startsWith(`${m.column}_`) || s.endsWith(`_${m.column}`))) : [];
  if (!missing.length) return "";
  const names = missing.map((m) => m.label);
  return `${missing.length === 1 ? "One measure" : `${missing.length} measures`} switched on for this run ${missing.length === 1 ? "has" : "have"} no figure here: ${listed(names)}. The Summary charts ${missing.length === 1 ? "it" : "them"}.`;
}

/** Lightbox navigation over the figures that have an image, wrapping. */
export function neighbour(count: number, index: number, delta: 1 | -1): number {
  return count === 0 ? -1 : (index + delta + count) % count;
}
