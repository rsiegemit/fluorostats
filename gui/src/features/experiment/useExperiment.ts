import { useMemo, useState } from "react";
import { useMeta } from "@/api/hooks";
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
import { useChannelCheck } from "./useChannelCheck";
import { useMemoryNote } from "./useMemoryNote";
import { blankQuestion, runStacks } from "./blankQuestion";
import { useLeaveOut } from "./LeaveOut";
import { thumbChannel, useImaging, useStackReads } from "./thumbs";
import { imagingNotes, unmeasurable } from "./imagingChecks";
import { useDuplicates } from "./Duplicates";
import { folderUnreadableProblems, onlyRead, readableDraft, unreadableProblems } from "./unreadable";
import { useFolderLeaveOut } from "./folderLeaveOut";
import { useLiveDeadCheck } from "./useLiveDeadCheck";

/** Everything the Experiment workspace shows and does: the experiment being set up, the
    analysis chosen for it, whether it can run, and running it. `firstRoot` is where
    pickers start before any stack has been chosen. */
export function useExperiment(catalog: Analysis[] | undefined, firstRoot: string | null) {
  const setup = useExperimentSetup();
  const { fill, nesting } = useFillFromFolder(setup);
  const { open, apply } = useOpenManifest(setup);
  useUrlSource(fill, open);
  const [outputBase, setOutputBase] = useState<string | null>(null);
  const { draft, inputDir, titleEdit, extras } = setup;

  const analyses = useMemo(() => catalog ?? [], [catalog]);
  const choice = useAnalysisChoice(analyses, setup);
  const { analysis, kind, manifestKind, blanksUsed, settings } = choice;
  const check = useExperimentManifest({ manifestKind, analysis, settings, draft, titleEdit, extras });

  const folderInputs = useFolderInputs(manifestKind ? null : (inputDir ?? draft.folder), analysis?.id, String(settings.condition_from ?? "parent"));
  // stacks the server cannot read, known from their thumbnails: never counted, and the run waits until they are left out
  // (a folder analysis's too: its files are each asked for, as the condition sheet's stacks are)
  const stackPaths = manifestKind ? draft.conditions.flatMap((c) => c.stacks.map((st) => st.path)) : folderInputs.paths;
  const reads = useStackReads(stackPaths, thumbChannel(settings));
  const { readable } = reads;
  // and those read that the analysis cannot measure (a 2D image for an analysis of depth, an all-zero stack): the same way out
  const imaging = useImaging(stackPaths);
  const unfit = useMemo(() => unmeasurable(imaging, analysis?.id), [imaging, analysis?.id]);
  const unreadable = useMemo(() => (unfit.size ? new Map([...reads.unreadable, ...unfit]) : reads.unreadable), [reads.unreadable, unfit]);
  const unfitPaths = useMemo(() => new Set(unfit.keys()), [unfit]);
  const leaveOutOfFolder = useFolderLeaveOut((st) => st.leaveOut);
  // the channels the settings list: the first stack's, of the experiment or of the folder a folder analysis reads,
  // asked for once the server has read it for its thumbnail, so never of a file it cannot read
  const firstStack = stackPaths.find((p) => readable.has(p)) ?? null;
  const meta = useMeta(firstStack);
  // depth from the first slice of a stack that starts above the gel: Experiment says so before the run
  const samples = draft.conditions.flatMap((c) => c.stacks.filter((st) => st.role === "primary" && readable.has(st.path)).map((st) => st.path));
  const aboveGel = useStartsAboveGel(samples, settings, kind === "depth");
  const effectiveInput = inputDir ?? draft.folder;
  // 2D coverage reads single-plane images: the first stack's planes say whether the folder holds z-stacks
  const firstMeta = analysis?.id === "quant2d" ? meta : null;

  // Live/Dead's channels, checked from the stacks' metadata: the run would refuse them stack by stack
  const liveDead = useLiveDeadCheck(onlyRead(draft, readable), settings, manifestKind === "viability");
  const mapped = useMemo(
    () => (manifestKind ? [...check.mapped, ...unreadableProblems(draft, unreadable, unfitPaths), ...liveDead.problems] : folderUnreadableProblems(unreadable, unfitPaths)),
    [manifestKind, check.mapped, draft, unreadable, unfitPaths, liveDead.problems],
  );
  const out = useLeaveOut(draft, setup.dispatch);
  /** Leave files that cannot be read out of the run: the sheet's stacks by id, a folder analysis's files by path (each with an Undo). */
  const leaveOutUnreadable = (ids: string[]) => (manifestKind ? out.leaveOut(ids) : effectiveInput && leaveOutOfFolder(effectiveInput, ids));
  // stacks in the experiment twice (a linked folder, a copied file): Run asks before counting them again
  const duplicates = useDuplicates(stackPaths);
  const leaveOutPaths = (paths: string[]) =>
    leaveOutUnreadable(manifestKind ? draft.conditions.flatMap((c) => c.stacks.filter((st) => paths.includes(st.path)).map((st) => st.id)) : paths);

  const plan = describeRun({
    analysis, manifestKind, blanksUsed, draft: readableDraft(draft, unreadable), validation: check.validation, mapped, folderInputs, effectiveInput,
    settingProblems: [...settingProblems(choice.params, settings), ...(liveDead.setting ? [liveDead.setting] : [])],
    firstPlanes: firstMeta?.data?.shape[1] ?? null,
  });
  const channels = meta.data?.channels ?? [];
  // each stack's metadata is asked for once the server has read it for its thumbnail: never one it cannot read
  const { notes: stackNotes, odd: oddChannels } = useChannelCheck(
    onlyRead(draft, readable),
    manifestKind,
    blanksUsed,
    Number.isInteger(settings.live_channel) && Number.isInteger(settings.dead_channel),
  );
  // stacks imaged at other pixel sizes or with other channels than the rest, said before the run (never of one left out as unfit)
  const measured = useMemo(() => new Map([...imaging].filter(([p]) => !unfit.has(p))), [imaging, unfit]);
  const channelNotes = useMemo(() => [...stackNotes, ...imagingNotes(measured)], [stackNotes, measured]);
  // a stack too large for this computer at these settings: Run says so, and how to fit it
  const memoryNote = useMemoryNote(analysis, meta.data?.path ?? null, settings);
  // files the run would measure as samples whose names look like blanks: Run asks about them first
  const blankAsk = blankQuestion(runStacks(draft, !!manifestKind, folderInputs.paths, String(settings.condition_from ?? "parent")));
  const submit = useSubmitRun({
    kind, blocked: plan.blocked, manifestKind, manifest: check.manifest, title: check.title, outputBase, input: effectiveInput, settings, draft, analysis, channels,
    conditions: folderInputs.names, leftOut: manifestKind ? [] : folderInputs.leftOut,
  });

  return {
    ...setup, ...choice, ...check, ...plan, ...submit,
    mapped, unreadable, out, leaveOutUnreadable, duplicates, leaveOutPaths,
    analyses, fill, nesting, apply, meta, channelNotes, oddChannels, memoryNote, aboveGel, blankAsk, outputBase, setOutputBase, effectiveInput,
    tuneHolds: tuneHolds(kind ? setup.overrides[kind] : undefined, setup.tuned),
    outputPreview: outputBase && kind ? joinPath(outputBase, outputFolderName(kind, check.today, check.previewSuffix)) : null,
    startFolder: dataFolder(draft) ?? firstRoot,
    showSheet: !!manifestKind && (setup.started || plan.counts.conditions > 0) && !setup.loading,
  };
}

export type Experiment = ReturnType<typeof useExperiment>;
