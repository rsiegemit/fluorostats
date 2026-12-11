import { useMemo, useState } from "react";
import { useMeta } from "@/api/hooks";
import { useApp } from "@/app/store";
import { type Analysis, ROLE, type StackMeta } from "@/api/types";
import { settingProblems } from "@/components";
import { useFolderInputs } from "./FolderInput";
import { useStartsAboveGel } from "@/features/analyze/SurfaceHint";
import { dataFolder, joinPath, outputFolderName } from "./naming";
import { describeRun } from "./runReadiness";
import { useAnalysisChoice } from "./useAnalysisChoice";
import { useExperimentManifest } from "./useExperimentManifest";
import { tuneHolds, useExperimentSetup, type ExperimentSetup } from "./useExperimentSetup";
import { useFillFromFolder, useOpenManifest, useUrlSource } from "./useSetupSources";
import { useSubmitRun } from "./useSubmitRun";
import { useBlankCheck, useChannelCheck } from "./useChannelCheck";
import { useMemoryNote } from "./useMemoryNote";
import { blankQuestion, runStacks } from "./blankQuestion";
import { useLeaveOut } from "./LeaveOut";
import { useLeaveOutFiles, useStackChecks } from "./useStackChecks";
import { folderUnreadableProblems, onlyRead, readableDraft, unreadableProblems } from "./unreadable";
import { useLiveDeadCheck } from "./useLiveDeadCheck";
import { useDepthWindows, useSignalLabel } from "./useDepthWindows";
import { useFieldScale } from "./useFieldScale";
import { useLiveDeadDefault } from "./useLiveDeadDefault";

/**
 * The metadata the settings name channels by, as the stacks do ("Alexa Fluor 488"): the experiment's first stack, else
 * the stack the settings were tuned on (or the one open in Explore), never "Channel 1" for the same channel. Before an
 * analysis is chosen, a first stack named for a live and a dead dye (Alexa Fluor 488 and PI) chooses Live/Dead.
 */
function useSettingsMeta(setup: ExperimentSetup, firstStack: string | null, first: StackMeta | undefined, analyses: readonly Analysis[]) {
  useLiveDeadDefault(setup.analysisId, setup.setAnalysisId, first?.channels.map((c) => c.name) ?? [], analyses);
  const openStack = useApp((st) => st.stackPath);
  return useMeta(firstStack ?? setup.tunedOn ?? openStack);
}

/** Everything the Experiment workspace shows and does: the experiment being set up, the
    analysis chosen for it, whether it can run, and running it. `firstRoot` is where
    pickers start before any stack has been chosen. */
export function useExperiment(catalog: Analysis[] | undefined, firstRoot: string | null) {
  const setup = useExperimentSetup();
  const analyses = useMemo(() => catalog ?? [], [catalog]);
  const choice = useAnalysisChoice(analyses, setup);
  const { analysis, kind, manifestKind, sheetKind, blanksUsed } = choice;
  const { fill, nesting, updating } = useFillFromFolder(setup, blanksUsed);
  const { open, apply } = useOpenManifest(setup);
  useUrlSource(fill, open);
  const [outputBase, setOutputBase] = useState<string | null>(null);
  const { draft, inputDir, titleEdit, extras } = setup;
  const overrides = kind ? setup.overrides[kind] : undefined;
  const { settings: windowed, deep } = useDepthWindows(choice.settings, draft, kind === "depth", overrides);
  // a folder analysis on the experiment's conditions reads their stacks, not a folder by itself
  const folderInputs = useFolderInputs(sheetKind ? null : (inputDir ?? draft.folder), analysis?.id, String(windowed.condition_from ?? "parent"));
  // stacks the server cannot read or the analysis cannot measure (the sheet's or the folder's): never counted, the run waits until they are left out
  // each file once: a time-lapse measured time point by time point is one file
  const stackPaths = sheetKind ? [...new Set(draft.conditions.flatMap((c) => c.stacks.map((st) => st.path)))] : folderInputs.paths;
  const { readable, unreadable, unfitPaths, notes: imagingSaid, duplicates, asks: imagingAsks } = useStackChecks(stackPaths, windowed, analysis?.id, sheetKind ? draft : null);
  // structure sizes fitted to the readable stacks' pixels and field, said so (a smallest structure wider than the field, too)
  const { settings: fitted, notes: sized } = useFieldScale(windowed, draft, readable, kind === "domains", overrides, choice.params);
  // the first stack's channels, asked for once the server has read it: never of a file it cannot read
  const firstStack = stackPaths.find((p) => readable.has(p)) ?? null;
  const meta = useMeta(firstStack);
  const settingsMeta = useSettingsMeta(setup, firstStack, meta.data, analyses);
  const settings = useSignalLabel(kind === "depth", fitted, meta.data?.channels, overrides, choice.params);
  const check = useExperimentManifest({ manifestKind, analysis, settings, draft, titleEdit, extras });
  // depth from the first slice of a stack that starts above the gel: Experiment says so before the run
  const samples = draft.conditions.flatMap((c) => c.stacks.filter((st) => st.role === ROLE.primary && readable.has(st.path)).map((st) => st.path));
  const aboveGel = useStartsAboveGel(samples, settings, kind === "depth");
  const effectiveInput = inputDir ?? draft.folder;

  // Live/Dead's channels, checked from the stacks' metadata: the run would refuse them stack by stack
  const liveDead = useLiveDeadCheck(onlyRead(draft, readable), settings, manifestKind === "viability");
  const mapped = useMemo(
    () => (sheetKind ? [...check.mapped, ...unreadableProblems(draft, unreadable, unfitPaths), ...liveDead.problems] : folderUnreadableProblems(unreadable, unfitPaths)),
    [sheetKind, check.mapped, draft, unreadable, unfitPaths, liveDead.problems],
  );
  const out = useLeaveOut(draft, setup.dispatch);
  const { leaveOutUnreadable, leaveOutPaths } = useLeaveOutFiles(sheetKind ? draft : null, out.leaveOut, effectiveInput);

  const plan = describeRun({
    analysis, sheetKind, blanksUsed, draft: readableDraft(draft, unreadable), validation: check.validation, mapped, folderInputs, effectiveInput, firstStack,
    settingProblems: [...settingProblems(choice.params, settings), ...(liveDead.setting ? [liveDead.setting] : [])],
    firstPlanes: analysis?.id === "quant2d" ? (meta.data?.shape[1] ?? null) : null, // 2D coverage on a folder of z-stacks is warned of
  });
  // each stack's metadata is asked for once the server has read it for its thumbnail: never one it cannot read
  const explicit = Number.isInteger(settings.live_channel) && Number.isInteger(settings.dead_channel);
  const { notes: stackNotes, odd: oddChannels } = useChannelCheck(onlyRead(draft, readable), manifestKind, explicit, analyses.find((a) => a.input === "folder")?.title ?? null);
  const channelNotes = useMemo(() => [...stackNotes, ...imagingSaid], [stackNotes, imagingSaid]); // and other pixel sizes or channels
  // a stack too large for this computer at these settings: Run says so, and how to fit it
  const memoryNote = useMemoryNote(analysis, meta.data?.path ?? null, settings);
  // several blanks short of their stacks, or of another size: one note per kind, each blank on request
  const blankNotes = useBlankCheck(onlyRead(draft, readable), manifestKind, blanksUsed);
  // files the run would measure as samples whose names look like blanks: Run asks about them first
  const blankAsk = blankQuestion(runStacks(draft, !!sheetKind, folderInputs.paths, String(settings.condition_from ?? "parent")), blanksUsed);
  // the conditions being filled again for another analysis: Run waits for them, and says so
  const blocked = updating ? "Updating the conditions…" : plan.blocked;
  const submit = useSubmitRun({
    kind, blocked, manifestKind, grouped: !!sheetKind && !manifestKind, manifest: check.manifest, title: check.title, outputBase, input: effectiveInput, settings, draft, analysis,
    channels: meta.data?.channels ?? [], conditions: folderInputs.names, leftOut: sheetKind ? [] : folderInputs.leftOut,
  });

  return {
    ...setup, ...choice, ...check, ...plan, ...submit,
    blocked, settings, mapped, unreadable, unfitPaths, out, leaveOutUnreadable, duplicates, leaveOutPaths, labelFiles: sheetKind ? [] : folderInputs.labelFiles, imagingAsks,
    analyses, fill, nesting, apply, meta, firstSlices: meta.isError ? null : meta.data?.shape[1], settingsChannels: settingsMeta.data?.channels ?? [], channelNotes: [...channelNotes, ...deep, ...sized], oddChannels, memoryNote, blankNotes, aboveGel, blankAsk, outputBase, setOutputBase, effectiveInput,
    tuneHolds: tuneHolds(kind ? setup.overrides[kind] : undefined, setup.tuned),
    outputPreview: outputBase && kind ? joinPath(outputBase, outputFolderName(kind, check.today, check.previewSuffix)) : null,
    startFolder: dataFolder(draft) ?? firstRoot,
    showSheet: !!sheetKind && (setup.started || plan.counts.conditions > 0) && !setup.loading,
  };
}

export type Experiment = ReturnType<typeof useExperiment>;
