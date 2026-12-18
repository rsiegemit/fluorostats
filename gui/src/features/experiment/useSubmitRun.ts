import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { api, ApiError, isDataFolderRefusal } from "@/api/client";
import { keys } from "@/api/hooks";
import type { Analysis, AnalysisId, ChannelInfo, Job, JobIn, Manifest, Param } from "@/api/types";
import { distinctTitle } from "@/lib/runName";
import { withoutReplaced } from "@/lib/unitPairs";
import type { SettingValues } from "@/components";
import { folderGroups, type ManifestKind } from "./manifest";
import { runNotes } from "./model";
import { commonFolder } from "./naming";
import { viewWillChange } from "@/lib/focusRescue";
import { mapProblems } from "./problems";
import { runErrorWords } from "./runErrors";
import { makePlan, useRunPlans } from "./runPlan";
import { forgetDraft } from "./savedDrafts";
import { figureSeriesHex } from "@/lib/color";
import type { Draft } from "./draft";

/** The Running screen of a job (Experiment, while it runs). */
export const runningHref = (jobId: string) => `/experiment?job=${encodeURIComponent(jobId)}`;

interface RunRequest {
  kind: AnalysisId | null;
  /** Why the run cannot start; a blocked run does nothing. */
  blocked: string | null;
  /** A manifest analysis; any other runs as a folder analysis on the experiment's conditions (`--conditions`). */
  manifestKind: ManifestKind | null;
  manifest: Manifest | null;
  title: string;
  /** The results folder the run writes, exactly as shown before it (named once, when the folder was chosen); null: the app's own. */
  outputDir: string | null;
  settings: SettingValues;
  draft: Draft;
  analysis: Analysis | undefined;
  /** The first stack's channels, to name a channel setting on the Running screen. */
  channels: readonly ChannelInfo[];
  /** The left-out stacks that cannot be read or measured (`useSkipped`): recorded as skipped. */
  skipped?: readonly string[];
  /** The depth (µm) of the shallowest counted stack the AUC windows were fitted to, else null: the run's record keeps it. */
  windowsFittedUm?: number | null;
}

// The settings of a manifest analysis that are options of its command, not manifest keys:
// its workers, and how it reads its files (a time-lapse, a pixel size the files lack).
const JOB_OPTIONS = ["workers", "time_points", "pixel_size_um", "z_step_um", "planes"];

/** A manifest run's command options: those of its settings that are set. */
export const jobOptions = (settings: SettingValues): SettingValues =>
  Object.fromEntries(JOB_OPTIONS.flatMap((k) => (settings[k] === undefined || settings[k] === null || settings[k] === "" ? [] : [[k, settings[k]]])));

/** A folder run's settings: those changed from the catalog's default (the command's own). A default
    the command is not given stays untyped, as on the command line: quant3d refuses a typed
    --min-branch-length beside --no-skeleton, even at its default. One another replaces (a radius in pixels beside one in µm,
    which the command refuses together) is left out. */
export const folderOptions = (params: readonly Param[], settings: SettingValues): SettingValues =>
  Object.fromEntries(Object.entries(withoutReplaced(settings)).filter(([k, v]) => JSON.stringify(v) !== JSON.stringify(params.find((p) => p.name === k)?.default)));

/** A folder run's settings with the files the user chose as blanks, left out of its samples (`--leave-out`). */
export const withLeftOut = (options: SettingValues, leaveOut: readonly string[]): SettingValues => ({
  ...options,
  ...(leaveOut.length ? { leave_out: [...leaveOut] } : {}),
});

/** A folder analysis run on the experiment's conditions: the folder holding every stack, and the
    conditions as groups in run order, each in its paper colour, the control marked (`--conditions`),
    so its plots draw them as Experiment and Results do. Extra fields go with their condition, recorded
    and not measured; the files chosen as blanks (`leaveOut`) are not measured; the left-out stacks are
    recorded as for any experiment. */
export function groupedJob(kind: AnalysisId, title: string, draft: Draft, options: SettingValues, leaveOut: readonly string[], output_dir: string | null, paper: string[] = figureSeriesHex(), skipped: readonly string[] = []): JobIn {
  const groups = folderGroups(draft, paper, leaveOut);
  // the folder holds the files left out as blanks too: --leave-out names files under it
  const input_dir = commonFolder([...groups.flatMap((g) => g.stacks.map((st) => st.path)), ...leaveOut]);
  // the blanks also go as --leave-out, so the run records them as blanks (blanks_left_out)
  return { kind, label: title, input_dir, groups, params: withLeftOut({ ...options, plot_percent: true }, leaveOut), output_dir, ...runNotes(draft, skipped) };
}

/** What tells a run apart from an earlier one of its name: its control and how many stacks it leaves out. */
export function runTraits(draft: Draft): string[] {
  const control = draft.conditions.length > 1 ? draft.conditions.find((c) => c.id === draft.control)?.name.trim() : undefined;
  const out = draft.leftOut?.length ?? 0;
  return [...(control ? [`${control} as control`] : []), ...(out ? [`${out} left out`] : [])];
}

/** Submit the run and show it running; a refused run reports the server's problems as text.
    `leaveOut`: the files of a folder analysis's run to leave out of its samples, as blanks. */
export function useSubmitRun({ kind, blocked, manifestKind, manifest, title, outputDir, settings: given, draft, analysis, channels, skipped = [], windowsFittedUm = null }: RunRequest) {
  const grouped = !manifestKind;
  const addPlan = useRunPlans((s) => s.add);
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string[]>([]);
  // an output folder inside the experiment's data, asked about in the server's words naming it; its retry writes there (`agreed`).
  // Asked of one folder (`dir`): once the output folder changes, the question and its agreement are gone.
  // `keep` runs it again with its files kept with the app's runs (no output folder of its own), as `retry` writes there.
  const [asked, setDataAsk] = useState<{ text: string; dir: string; retry: () => Promise<void>; keep: () => Promise<void> } | null>(null);
  const dataAsk = asked && asked.dir === outputDir ? asked : null;

  const run = async (leaveOut: readonly string[] = [], answered: SettingValues = {}, agreed: string | null = null, output: string | null = outputDir) => {
    // settings a question before the run just set (a time-lapse, a pixel size): this render has not seen them yet
    const settings = { ...given, ...answered };
    if (!kind || blocked) return;
    setSubmitting(true);
    setSubmitError([]);
    setDataAsk(null);
    const output_dir = output;
    // an agreement holds for the folder it was given for only
    const confirm_output = agreed !== null && agreed === output_dir ? agreed : null;
    // never two runs of one name in Runs: a run of a name already used is told apart by what it is, else "… 2"
    const label = distinctTitle(title, (queryClient.getQueryData<Job[]>(keys.jobs) ?? []).map((j) => j.label), runTraits(draft));
    try {
      const job = manifestKind
        ? await api.submitJob({ kind, label, manifest, output_dir, confirm_output, params: jobOptions(settings), ...runNotes(draft, skipped), ...(windowsFittedUm === null ? {} : { windows_fitted_um: windowsFittedUm }) })
        : await api.submitJob({ ...groupedJob(kind, label, draft, folderOptions(analysis?.params ?? [], settings), leaveOut, output_dir, undefined, skipped), confirm_output });
      void queryClient.invalidateQueries({ queryKey: keys.jobs });
      // run: no window offers to continue it as an experiment still being set up
      forgetDraft(draft);
      queryClient.removeQueries({ queryKey: ["savedDrafts"] });
      if (analysis) addPlan(makePlan({ jobId: job.id, analysis, title: label, draft, settings: withoutReplaced(settings), channels, grouped }));
      viewWillChange();
      navigate(runningHref(job.id));
    } catch (e) {
      if (isDataFolderRefusal(e) && output_dir) setDataAsk({ text: e.message, dir: output_dir, retry: () => run(leaveOut, answered, output_dir), keep: () => run(leaveOut, answered, null, null) });
      else setSubmitError(e instanceof ApiError && e.problems.length ? mapProblems(e.problems, draft).map((p) => p.text) : [runErrorWords(e instanceof Error ? e.message : String(e))]);
    } finally {
      setSubmitting(false);
    }
  };
  const clearSubmitError = () => (setSubmitError([]), setDataAsk(null));

  return { run, submitting, submitError, clearSubmitError, dataAsk: dataAsk?.text ?? null, confirmDataFolder: () => void dataAsk?.retry(), keepInRuns: () => void dataAsk?.keep() };
}
