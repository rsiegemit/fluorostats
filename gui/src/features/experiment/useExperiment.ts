import { useMemo, useState } from "react";
import { useMeta } from "@/api/hooks";
import { useApp } from "@/app/store";
import type { Analysis } from "@/api/types";
import { settingProblems } from "@/components";
import { useFolderInputs } from "./FolderInput";
import { useStartsAboveGel } from "@/features/analyze/SurfaceHint";
import { dataFolder, joinPath, outputFolderName } from "./naming";
import { describeRun } from "./runReadiness";
import { useAnalysisChoice } from "./useAnalysisChoice";
import { useExperimentManifest } from "./useExperimentManifest";
import { tuneHolds, useExperimentSetup } from "./useExperimentSetup";
import { useFillFromFolder, useOpenManifest, useUrlSource } from "./useSetupSources";
import { useSubmitRun } from "./useSubmitRun";
import { useBlankCheck, useChannelCheck } from "./useChannelCheck";
import { useMemoryNote } from "./useMemoryNote";
import { blankQuestion, runStacks } from "./blankQuestion";
import { useLeaveOut } from "./LeaveOut";
import { thumbChannel, useStackReads } from "./thumbs";
import { onlyRead, readableDraft, unreadableProblems } from "./unreadable";
import { useLiveDeadCheck } from "./useLiveDeadCheck";
import { useDepthWindows, withSignalLabel } from "./useDepthWindows";
import { useLiveDeadDefault } from "./useLiveDeadDefault";

/** Everything the Experiment workspace shows and does: the experiment being set up, the
    analysis chosen for it, whether it can run, and running it. `firstRoot` is where
    pickers start before any stack has been chosen. */
export function useExperiment(catalog: Analysis[] | undefined, firstRoot: string | null) {
  const setup = useExperimentSetup();
  const analyses = useMemo(() => catalog ?? [], [catalog]);
  const choice = useAnalysisChoice(analyses, setup);
  const { analysis, kind, manifestKind, blanksUsed } = choice;
  const { fill, nesting } = useFillFromFolder(setup, blanksUsed);
  const { open, apply } = useOpenManifest(setup);
  useUrlSource(fill, open);
  const [outputBase, setOutputBase] = useState<string | null>(null);
  const { draft, inputDir, titleEdit, extras } = setup;
  // a depth run's default AUC windows fit its stacks; windows the user set stay, said when they reach past some
  const overrides = kind ? setup.overrides[kind] : undefined;
  const { settings: fitted, deep } = useDepthWindows(choice.settings, draft, kind === "depth", overrides);

  const folderInputs = useFolderInputs(manifestKind ? null : (inputDir ?? draft.folder), analysis?.id, String(fitted.condition_from ?? "parent"));
  // stacks the server cannot read, known from their thumbnails: never counted, and the run waits until they are left out
  const stackPaths = manifestKind ? draft.conditions.flatMap((c) => c.stacks.map((st) => st.path)) : [];
  const { unreadable, readable } = useStackReads(stackPaths, thumbChannel(fitted));
  // the channels the settings list: the first stack's, of the experiment or of the folder a folder analysis reads,
  // asked for once the server has read it for its thumbnail, so never of a file it cannot read
  const firstStack = manifestKind ? (stackPaths.find((p) => readable.has(p)) ?? null) : folderInputs.first;
  const meta = useMeta(firstStack);
  // a depth run's figures name the dye by its channel's name, not "Signal", unless the user named it
  const settings = useMemo(() => (kind === "depth" ? withSignalLabel(fitted, meta.data?.channels, overrides, choice.params.find((p) => p.name === "signal_label")?.default) : fitted), [kind, fitted, meta.data?.channels, overrides, choice.params]);
  const check = useExperimentManifest({ manifestKind, analysis, settings, draft, titleEdit, extras });
  useLiveDeadDefault(setup.analysisId, setup.setAnalysisId, meta.data?.channels.map((c) => c.name) ?? [], analyses);
  // the settings name channels as the stacks do ("Alexa Fluor 488"): before the experiment holds one, as the
  // stack the settings were tuned on (or the one open in Explore) names them, never "Channel 1" for the same channel
  const openStack = useApp((st) => st.stackPath);
  const settingsMeta = useMeta(firstStack ?? setup.tunedOn ?? openStack);
  // depth from the first slice of a stack that starts above the gel: Experiment says so before the run
  const samples = draft.conditions.flatMap((c) => c.stacks.filter((st) => st.role === "primary" && readable.has(st.path)).map((st) => st.path));
  const aboveGel = useStartsAboveGel(samples, settings, kind === "depth");
  const effectiveInput = inputDir ?? draft.folder;
  // 2D coverage reads single-plane images: the first stack's planes say whether the folder holds z-stacks
  const firstMeta = analysis?.id === "quant2d" ? meta : null;

  // Live/Dead's channels, checked from the stacks' metadata: the run would refuse them stack by stack
  const liveDead = useLiveDeadCheck(onlyRead(draft, readable), settings, manifestKind === "viability");
  const mapped = useMemo(() => [...check.mapped, ...unreadableProblems(draft, unreadable), ...liveDead.problems], [check.mapped, draft, unreadable, liveDead.problems]);
  const out = useLeaveOut(draft, setup.dispatch);

  const plan = describeRun({
    analysis, manifestKind, blanksUsed, draft: readableDraft(draft, unreadable), validation: check.validation, mapped, folderInputs, effectiveInput,
    settingProblems: [...settingProblems(choice.params, settings), ...(liveDead.setting ? [liveDead.setting] : [])],
    firstPlanes: firstMeta?.data?.shape[1] ?? null,
  });
  const channels = meta.data?.channels ?? [];
  // each stack's metadata is asked for once the server has read it for its thumbnail: never one it cannot read
  const { notes: channelNotes, odd: oddChannels } = useChannelCheck(
    onlyRead(draft, readable),
    manifestKind,
    Number.isInteger(settings.live_channel) && Number.isInteger(settings.dead_channel),
    // for one-channel stacks, the first analysis that reads a folder of single-stain stacks
    analyses.find((a) => a.input === "folder")?.title ?? null,
  );
  // a stack too large for this computer at these settings: Run says so, and how to fit it
  const memoryNote = useMemoryNote(analysis, meta.data?.path ?? null, settings);
  // several blanks short of their stacks, or of another size: one note per kind, each blank on request
  const blankNotes = useBlankCheck(onlyRead(draft, readable), manifestKind, blanksUsed);
  // files the run would measure as samples whose names look like blanks: Run asks about them first
  const blankAsk = blankQuestion(runStacks(draft, !!manifestKind, folderInputs.paths, String(settings.condition_from ?? "parent")), blanksUsed);
  const submit = useSubmitRun({ kind, blocked: plan.blocked, manifestKind, manifest: check.manifest, title: check.title, outputBase, input: effectiveInput, settings, draft, analysis, channels, conditions: folderInputs.names });

  return {
    ...setup, ...choice, ...check, ...plan, ...submit,
    settings, mapped, unreadable, out,
    analyses, fill, nesting, apply, meta, settingsChannels: settingsMeta.data?.channels ?? [], channelNotes: [...channelNotes, ...deep], oddChannels, memoryNote, blankNotes, aboveGel, blankAsk, outputBase, setOutputBase, effectiveInput,
    tuneHolds: tuneHolds(kind ? setup.overrides[kind] : undefined, setup.tuned),
    outputPreview: outputBase && kind ? joinPath(outputBase, outputFolderName(kind, check.today, check.previewSuffix)) : null,
    startFolder: dataFolder(draft) ?? firstRoot,
    showSheet: !!manifestKind && (setup.started || plan.counts.conditions > 0) && !setup.loading,
  };
}

export type Experiment = ReturnType<typeof useExperiment>;
