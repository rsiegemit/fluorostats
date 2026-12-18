// What a submitted run will measure, kept for the Running screen: its stacks in
// order with their conditions, and its settings as read-only rows. The server
// streams only counts and log lines, so the page remembers the plan it sent.

import { sampleNoun } from "@/lib/sampleNoun";
import { create } from "zustand";
import { type Analysis, type ChannelInfo, type Param, ROLE } from "@/api/types";
import { formatWindows } from "@/lib/windows";
import { sizeReplaced } from "@/lib/recordCompute";
import { rowLabel } from "@/lib/unitPairs";
import type { Obj } from "@/lib/jsonValues";
import { sharedStems, stackLabel, stackName } from "./model";
import { draftColors } from "./draftColors";
import type { Draft } from "./draft";

export interface PlannedStack {
  /** The manifest group (condition) name and stack label, as the run's log names them. */
  group: string;
  label: string;
  /** The name shown beside its condition. */
  name: string;
  path: string;
  color: number;
  /** Its condition's colour as the board draws it (`draftColors`); "" until the palette is read. */
  hex?: string;
}

interface SettingRow {
  label: string;
  value: string;
}

export interface RunPlan {
  jobId: string;
  kind: string;
  title: string;
  /** Empty for a folder analysis (its stacks are found by the run). */
  stacks: PlannedStack[];
  settings: SettingRow[];
  control: string | null;
  channel: number;
  /** The run draws per-stack figures as it goes (domains), which a stop keeps. */
  figures: boolean;
  /** What a sample of it is called (`sampleNoun`); absent in a plan kept from before. */
  noun?: string;
}

/**
 * One setting's value in words: a choice's label, a channel's name, a number with its unit.
 * A switch is in the sense the form shows it ("Measure network branches", not --no-skeleton);
 * one left unset is at its default.
 */
export function settingValue(p: Param, given: unknown, channels: readonly ChannelInfo[]): string {
  const v = given === undefined && typeof p.default === "boolean" ? p.default : given;
  if (v === null || v === undefined || v === "") return "Automatic";
  if (typeof v === "boolean") return v ? "On" : "Off";
  if (p.kind === "channel" && typeof v === "number") return channels[v]?.name ?? `Channel ${v + 1}`;
  if (p.kind === "windows") return formatWindows(v);
  if (typeof v === "string") return p.choice_labels?.[v] ?? v;
  if (typeof v === "number") return p.unit ? `${v}\u202f${p.unit}` : String(v);
  return Array.isArray(v) ? v.join(", ") : JSON.stringify(v);
}

/** Whether the user changed `p` from its default: a value given that is not the default. */
const changed = (p: Param, v: unknown) => v !== undefined && v !== null && v !== "" && JSON.stringify(v) !== JSON.stringify(p.default);

/** A switch that is on in this run (at its default or set), as the form shows it. */
const switchedOn = (p: Param, v: unknown) => settingValue(p, v, []) === "On";

/** The settings shown without "more settings": the ones a run is usually read by, any other the user changed, and every
    switch that is on (a switch under "more settings", such as Live and dead by depth, is part of this run). */
const settingRows = (params: readonly Param[], values: Record<string, unknown>, channels: readonly ChannelInfo[]): SettingRow[] =>
  params
    // the size limit a limit in µm³ (µm²) replaced is no setting of this run, as the Record has it
    .filter((p) => ((!p.advanced && !p.needs) || changed(p, values[p.name]) || switchedOn(p, values[p.name])) && !sizeReplaced(values as Obj, p.name))
    // a size in two units by its row's name, as the form and the Repeat menu have it, the value saying the unit
    .map((p) => ({ label: rowLabel(p, params), value: settingValue(p, values[p.name], channels) }));

interface PlanInput {
  jobId: string;
  analysis: Analysis;
  title: string;
  draft: Draft;
  settings: Record<string, unknown>;
  channels: readonly ChannelInfo[];
  /** A folder analysis run on the experiment's conditions: they decide the conditions, not "Condition comes from". */
  grouped?: boolean;
}

/** The experiment's conditions by name, each with its samples: "Control (2), Treated (3)". */
const conditionsWords = (draft: Draft) =>
  draft.conditions
    .map((c) => ({ name: c.name.trim(), n: c.stacks.filter((st) => st.role === ROLE.primary).length }))
    .filter((c) => c.n > 0)
    .map((c) => `${c.name} (${c.n})`)
    .join(", ");

export function makePlan({ jobId, analysis, title, draft, settings, channels, grouped = false }: PlanInput): RunPlan {
  const shared = sharedStems(draft);
  const hex = draftColors(draft);
  const stacks = analysis.input === "manifest" ? draft.conditions.flatMap((c) => c.stacks.map((st) => ({ group: c.name, label: stackLabel(c, st, shared), name: stackName(st), path: st.path, color: c.color, hex: hex.get(c.id) ?? "" }))) : [];
  return {
    jobId,
    kind: analysis.id,
    title,
    stacks,
    settings: grouped
      ? [{ label: "Conditions", value: conditionsWords(draft) }, ...settingRows(analysis.params.filter((p) => p.name !== "condition_from"), settings, channels)]
      : settingRows(analysis.params, settings, channels),
    control: draft.conditions.find((c) => c.id === draft.control)?.name ?? null,
    channel: typeof settings.channel === "number" ? settings.channel : 0,
    figures: !!analysis.stack_figures && settings.figures !== false,
    noun: sampleNoun(analysis),
  };
}

interface Plans {
  plans: Record<string, RunPlan>;
  /** The run this page started last: Experiment shows it while it runs. */
  latest: string | null;
  add: (plan: RunPlan) => void;
  /** Back to the conditions: Experiment no longer shows the last run. */
  dismiss: () => void;
}

export const useRunPlans = create<Plans>((set) => ({
  plans: {},
  latest: null,
  add: (plan) => set((s) => ({ plans: { ...s.plans, [plan.jobId]: plan }, latest: plan.jobId })),
  dismiss: () => set({ latest: null }),
}));
