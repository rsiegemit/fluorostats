import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { api, ApiError } from "@/api/client";
import { keys } from "@/api/hooks";
import type { Analysis, AnalysisId, ChannelInfo, Job, JobIn, Manifest, Param } from "@/api/types";
import { uniqueTitle } from "@/lib/runName";
import type { SettingValues } from "@/components";
import { folderGroups, type ManifestKind } from "./manifest";
import { runNotes, type Draft } from "./model";
import { commonFolder, joinPath, outputFolderName } from "./naming";
import { viewWillChange } from "@/lib/focusRescue";
import { mapProblems } from "./problems";
import { makePlan, useRunPlans } from "./runPlan";
import { forgetDraft } from "./savedDrafts";
import { conditionSeries, figureHexOf, figureSeriesHex } from "@/lib/color";
import { orderedSeries } from "@/features/commands/commandModel";

/** The Running screen of a job (Experiment, while it runs). */
export const runningHref = (jobId: string) => `/experiment?job=${encodeURIComponent(jobId)}`;

interface RunRequest {
  kind: AnalysisId | null;
  /** Why the run cannot start; a blocked run does nothing. */
  blocked: string | null;
  manifestKind: ManifestKind | null;
  /** A folder analysis run on the experiment's conditions (`--conditions`), not on a folder's own layout. */
  grouped?: boolean;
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
  /** A folder run's files left out by the user (a file that cannot be read): passed as --leave-out and recorded as left out, not as blanks. */
  leftOut?: readonly string[];
}

// The settings of a manifest analysis that are options of its command, not manifest keys:
// its workers, and how it reads its files (a time-lapse, a pixel size the files lack).
const JOB_OPTIONS = ["workers", "time_points", "pixel_size_um", "z_step_um"];

/** A manifest run's command options: those of its settings that are set. */
export const jobOptions = (settings: SettingValues): SettingValues =>
  Object.fromEntries(JOB_OPTIONS.flatMap((k) => (settings[k] === undefined || settings[k] === null || settings[k] === "" ? [] : [[k, settings[k]]])));

/**
 * A folder run's plots drawn as its board will draw them (quant --plot-order, --plot-colors,
 * --plot-percent): its conditions (by folder) in natural order, a dose or time series with
 * its base first as the board orders it (`orderedSeries`), each in its paper colour, and
 * fractions in %. Grouped another way, only the percentages: the conditions are not known
 * before the run. A name holding a comma or an equals sign cannot be listed.
 */
export function plotLook(names: readonly string[], conditionFrom: unknown, paper: readonly string[] = figureSeriesHex()): SettingValues {
  const order = orderedSeries(names, null) ?? names;
  // every condition keeps its board colour, the ones that cannot be listed included
  const series = conditionSeries(order);
  const listable = order.map((n, i) => ({ n, colour: figureHexOf(paper, series[i]!) })).filter(({ n }) => !/[,=]/.test(n));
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

/** A folder analysis run on the experiment's conditions: the folder holding every stack, and the
    conditions as groups in run order, each in its paper colour, the control marked (`--conditions`),
    so its plots draw them as Experiment and Results do. Extra fields and the files chosen as blanks
    (`leaveOut`) are not measured; the left-out stacks are recorded as for any experiment. */
export function groupedJob(kind: AnalysisId, title: string, draft: Draft, options: SettingValues, leaveOut: readonly string[], output_dir: string | null, paper: string[] = figureSeriesHex()): JobIn {
  const groups = folderGroups(draft, paper, leaveOut);
  // the folder holds the files left out as blanks too: --leave-out names files under it
  const input_dir = commonFolder([...groups.flatMap((g) => g.stacks.map((st) => st.path)), ...leaveOut]);
  // the blanks also go as --leave-out, so the run records them as blanks (blanks_left_out)
  return { kind, label: title, input_dir, groups, params: withLeftOut({ ...options, plot_percent: true }, leaveOut), output_dir, ...runNotes(draft) };
}

/** Submit the run and show it running; a refused run reports the server's problems as text.
    `leaveOut`: the files of a folder run to leave out of its samples, as blanks. */
export function useSubmitRun({ kind, blocked, manifestKind, grouped = false, manifest, title, outputBase, input, settings: given, draft, analysis, channels, conditions = [], leftOut = [] }: RunRequest) {
  const addPlan = useRunPlans((s) => s.add);
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string[]>([]);

  const run = async (leaveOut: readonly string[] = [], labelImages: LabelImages | null = null, answered: SettingValues = {}) => {
    // settings a question before the run just set (a time-lapse, a pixel size): this render has not seen them yet
    const settings = { ...given, ...answered };
    if (!kind || blocked) return;
    setSubmitting(true);
    setSubmitError([]);
    const output_dir = outputBase ? joinPath(outputBase, outputFolderName(kind, new Date())) : null;
    // never two runs of one name in Runs: a repeat gets "… 2"
    const label = uniqueTitle(title, (queryClient.getQueryData<Job[]>(keys.jobs) ?? []).map((j) => j.label));
    try {
      const job = manifestKind
        ? await api.submitJob({ kind, label, manifest, output_dir, params: jobOptions(settings), ...runNotes(draft) })
        : grouped
          ? await api.submitJob(groupedJob(kind, label, draft, folderOptions(analysis?.params ?? [], settings), leaveOut, output_dir))
          : await api.submitJob({
              kind, label, input_dir: input, output_dir,
              params: withLeftOut({ ...folderOptions(analysis?.params ?? [], settings), ...plotLook(conditions, settings.condition_from ?? "parent") }, [...leftOut, ...leaveOut], labelImages),
              // the files left out of a folder run by the user (one that could not be read): recorded as left out, not as blanks
              ...(leftOut.length ? { left_out: [...leftOut] } : {}),
            });
      void queryClient.invalidateQueries({ queryKey: keys.jobs });
      // run: no window offers to continue it as an experiment still being set up
      forgetDraft(draft);
      queryClient.removeQueries({ queryKey: ["savedDrafts"] });
      if (analysis) addPlan(makePlan({ jobId: job.id, analysis, title: label, draft, settings, channels, grouped }));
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
