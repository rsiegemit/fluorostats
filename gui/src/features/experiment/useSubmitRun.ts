import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { api, ApiError } from "@/api/client";
import { keys } from "@/api/hooks";
import type { Analysis, AnalysisId, ChannelInfo, Manifest, Param } from "@/api/types";
import type { SettingValues } from "@/components";
import type { ManifestKind } from "./manifest";
import { runNotes, type Draft } from "./model";
import { joinPath, outputFolderName } from "./naming";
import { viewWillChange } from "@/lib/focusRescue";
import { mapProblems } from "./problems";
import { makePlan, useRunPlans } from "./runPlan";
import { conditionSeries, figureHexOf, figureSeriesHex } from "@/lib/color";

/** The Running screen of a job (Experiment, while it runs). */
export const runningHref = (jobId: string) => `/experiment?job=${encodeURIComponent(jobId)}`;

interface RunRequest {
  kind: AnalysisId | null;
  /** Why the run cannot start; a blocked run does nothing. */
  blocked: string | null;
  manifestKind: ManifestKind | null;
  manifest: Manifest | null;
  title: string;
  outputBase: string | null;
  /** The folder a folder analysis reads. */
  input: string | null;
  settings: SettingValues;
  draft: Draft;
  analysis: Analysis | undefined;
  /** The first stack's channels, to name a channel setting on the Running screen. */
  channels: readonly ChannelInfo[];
  /** A folder run's conditions, by folder in natural order, for its plots' order and colours. */
  conditions?: readonly string[];
}

// The settings of a manifest analysis that are options of its command, not manifest keys.
const JOB_OPTIONS = ["workers"];

/** A manifest run's command options: those of its settings that are set. */
export const jobOptions = (settings: SettingValues): SettingValues =>
  Object.fromEntries(JOB_OPTIONS.flatMap((k) => (settings[k] === undefined || settings[k] === null || settings[k] === "" ? [] : [[k, settings[k]]])));

/**
 * A folder run's plots drawn as its board will draw them (quant --plot-order, --plot-colors,
 * --plot-percent): its conditions (by folder) in natural order, each in its paper colour,
 * and fractions in %. Grouped another way, only the percentages: the conditions are not
 * known before the run. A name holding a comma or an equals sign cannot be listed.
 */
export function plotLook(names: readonly string[], conditionFrom: unknown, paper: readonly string[] = figureSeriesHex()): SettingValues {
  // every condition keeps its board colour, the ones that cannot be listed included
  const series = conditionSeries(names);
  const listable = names.map((n, i) => ({ n, colour: figureHexOf(paper, series[i]!) })).filter(({ n }) => !/[,=]/.test(n));
  if (conditionFrom !== "parent" || !listable.length) return { plot_percent: true };
  return {
    plot_order: listable.map(({ n }) => n).join(", "),
    plot_colors: listable.map(({ n, colour }) => `${n}=${colour}`).join(", "),
    plot_percent: true,
  };
}

/** A folder run's settings: those changed from the catalog's default (the command's own). A default
    the command is not given stays untyped, as on the command line: quant3d refuses a typed
    --min-branch-length beside --no-skeleton, even at its default. */
export const folderOptions = (params: readonly Param[], settings: SettingValues): SettingValues =>
  Object.fromEntries(Object.entries(settings).filter(([k, v]) => JSON.stringify(v) !== JSON.stringify(params.find((p) => p.name === k)?.default)));

/** A folder run's settings with the files the user chose as blanks, left out of its samples (`--leave-out`), and
    what Run was told about the files named like label images (`--label-images`: "all" left out, "none" measured). */
export const withLeftOut = (options: SettingValues, leaveOut: readonly string[], labelImages: LabelImages | null = null): SettingValues => ({
  ...options,
  ...(leaveOut.length ? { leave_out: [...leaveOut] } : {}),
  ...(labelImages ? { label_images: labelImages } : {}),
});

/** Run's answer about the files named like label images: leave them all out, or measure them all. */
export type LabelImages = "all" | "none";

/** Submit the run and show it running; a refused run reports the server's problems as text.
    `leaveOut`: the files of a folder run to leave out of its samples, as blanks. */
export function useSubmitRun({ kind, blocked, manifestKind, manifest, title, outputBase, input, settings, draft, analysis, channels, conditions = [] }: RunRequest) {
  const addPlan = useRunPlans((s) => s.add);
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string[]>([]);

  const run = async (leaveOut: readonly string[] = [], labelImages: LabelImages | null = null) => {
    if (!kind || blocked) return;
    setSubmitting(true);
    setSubmitError([]);
    const output_dir = outputBase ? joinPath(outputBase, outputFolderName(kind, new Date())) : null;
    try {
      const job = manifestKind
        ? await api.submitJob({ kind, label: title, manifest, output_dir, params: jobOptions(settings), ...runNotes(draft) })
        : await api.submitJob({ kind, label: title, input_dir: input, params: withLeftOut({ ...folderOptions(analysis?.params ?? [], settings), ...plotLook(conditions, settings.condition_from ?? "parent") }, leaveOut, labelImages), output_dir });
      void queryClient.invalidateQueries({ queryKey: keys.jobs });
      if (analysis) addPlan(makePlan({ jobId: job.id, analysis, title, draft, settings, channels }));
      viewWillChange();
      navigate(runningHref(job.id));
    } catch (e) {
      setSubmitError(e instanceof ApiError && e.problems.length ? mapProblems(e.problems, draft).map((p) => p.text) : [(e as Error).message]);
    } finally {
      setSubmitting(false);
    }
  };

  return { run, submitting, submitError, clearSubmitError: () => setSubmitError([]) };
}
