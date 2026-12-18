import { useCallback, useMemo, useRef, useState } from "react";
import { useMeta } from "@/api/hooks";
import { useApp } from "@/app/store";
import { type Analysis, type ChannelInfo, ROLE } from "@/api/types";
import { settingProblems } from "@/components";
import { useStartsAboveGel } from "@/features/analyze/SurfaceHint";
import { useAnalyze } from "@/features/analyze/analyzeStore";
import { dirname } from "@/lib/format";
import { dataFolder, joinPath, runFolderName, shortSuffix } from "./naming";
import { describeRun, windowInReference } from "./runReadiness";
import { useAnalysisChoice } from "./useAnalysisChoice";
import { useExperimentManifest } from "./useExperimentManifest";
import { fromExplore, givenValues, tuneHolds, tuneShown, useExperimentSetup, type ExperimentSetup } from "./useExperimentSetup";
import { useFillFromFolder, useOpenManifest, useUrlSource } from "./useSetupSources";
import { useSubmitRun } from "./useSubmitRun";
import { useBlankCheck, useChannelCheck } from "./useChannelCheck";
import { useMemoryNote } from "./useMemoryNote";
import { blankQuestion, controlName, runStacks, type UsedBlank } from "./blankQuestion";
import { useLeaveOut } from "./LeaveOut";
import { useDuplicateQuestion } from "./Duplicates";
import { fillStart, useOpenDataset } from "./openDataset";
import { channelFileProblems } from "./channelFiles";
import { unusableReasons, useLeaveOutFiles, useSkipped, useStackChecks } from "./useStackChecks";
import { withSavedObjects } from "./savedObjects";
import { samplesNoun, useShortcutSettings } from "./shortcuts2d";
import { hasTimeLapse, withTimeAnswer } from "./timeAnswer";
import { commonChannels, useHeaders } from "./headers";
import { draftByImage } from "./model";
import { useStacksUnder } from "@/features/jobs/useTreeStacks";
import { onlyRead, readableDraft, unreadableProblems } from "./unreadable";
import { otherPlanesAnalysis } from "./imagingChecks";
import type { MappedProblem } from "./problems";
import { useLiveDeadCheck } from "./useLiveDeadCheck";
import { WINDOWS } from "@/lib/aucWindows";
import { useDepthWindows, useSignalLabel } from "./useDepthWindows";
import { useFieldScale } from "./useFieldScale";
import { channelAsk } from "./channelAsk";
import { imagingCalibration } from "@/lib/calibration";

/**
 * The channels the settings are named by, as the stacks do ("Alexa Fluor 488"): the experiment's first stack; before a
 * fill, those most of the open dataset's stacks hold (never one odd stack last seen in Explore: r13 walk-3 I-o), else
 * the stack the settings were tuned on (or the one open in Explore), never "Channel 1" for the same channel.
 */
function useSettingsChannels(setup: ExperimentSetup, firstStack: string | null, dataset: string | null) {
  const openStack = useApp((st) => st.stackPath);
  const under = useStacksUnder(firstStack ? null : dataset);
  const common = commonChannels(useHeaders(firstStack ? [] : under.readable));
  const meta = useMeta(firstStack ?? setup.tunedOn ?? openStack);
  const read = !firstStack && common.length ? common : meta.isLoading ? null : (meta.data?.channels ?? []);
  // while a stack's channels are read (after a fill), the names shown before stay, else the setting says it reads them:
  // never a stand-in "Channel 1" (r14 walk-1 N-4)
  const shown = useRef<ChannelInfo[]>([]);
  if (read?.length) shown.current = read;
  return read ?? (shown.current.length ? shown.current : null);
}

/** The stacks' problems, without those that fail only for a blank the check already names (`checked`): said once, by the blank's own problem. */
export function stackProblems(checked: readonly MappedProblem[], stacks: MappedProblem[]): MappedProblem[] {
  const blankSaid = new Set(checked.filter((p) => p.blank && !p.missing).map((p) => p.conditionId));
  // a file already said to be missing is never said again as one that cannot be read, nor counted twice (r14 walk-3 R14-2)
  const missing = new Set(checked.filter((p) => p.missing && !p.blank).flatMap((p) => p.stackIds));
  return stacks.filter((p) => !(p.blankless && blankSaid.has(p.conditionId)) && !p.stackIds.every((id) => missing.has(id)));
}

/** The blank Explore subtracted where the experiment was tuned (`UsedBlank`), or on the stack open there when the settings
    came over unchanged (its blank is no setting, so no tune is recorded: r13 walk-1 M-h): chosen there, or left to its
    default; null with no stack. */
export function useExploreBlank(tunedOn: string | null): UsedBlank | null {
  const chosen = useAnalyze((st) => st.blanks);
  const openStack = useApp((st) => st.stackPath);
  const stack = tunedOn ?? openStack;
  const folder = stack ? dirname(stack) : null;
  return folder === null ? null : { folder, path: chosen[folder] };
}

/**
 * Where the run's results go: in a folder the user chose (`outputBase`), a results folder named once, when that folder
 * is chosen, named as the run is (`outputDir` of its title), so the name shown before the run is the one asked for; null for the app's own folder.
 */
function useOutputFolder(kind: string | null) {
  const [output, setOutput] = useState<{ base: string; at: Date; suffix: string } | null>(null);
  const setOutputBase = useCallback((base: string | null) => setOutput(base ? { base, at: new Date(), suffix: shortSuffix() } : null), []);
  return { outputBase: output?.base ?? null, setOutputBase, outputDir: (title: string | null) => (output && kind ? joinPath(output.base, runFolderName(title, kind, output.at, output.suffix)) : null) };
}

/** Everything the Experiment workspace shows and does: the experiment being set up, the
    analysis chosen for it, whether it can run, and running it. `firstRoot` is where
    pickers start before any stack has been chosen. */
export function useExperiment(catalog: Analysis[] | undefined, firstRoot: string | null) {
  const openDataset = useOpenDataset();
  const setup = useExperimentSetup(openDataset);
  const analyses = useMemo(() => catalog ?? [], [catalog]);
  const choice = useAnalysisChoice(analyses, setup);
  const { analysis, kind, manifestKind, sheetKind, blanksUsed } = choice;
  // the analyses that take blanks named where a fill leaves a blank out for want of one (`blankTakers`: r15 walk-6 N6)
  const { fill, nesting, updating, pooledQuestion } = useFillFromFolder(setup, blanksUsed, analysis?.planes === "2d", analyses.find((a) => a.general && a.planes === "2d"), useMemo(() => analyses.filter((a) => a.uses_blank).map((a) => a.title), [analyses]));
  const { open, apply } = useOpenManifest(setup);
  useUrlSource(fill, open);
  const { outputBase, setOutputBase, outputDir: outputIn } = useOutputFolder(kind);
  const { draft, inputDir, titleEdit, extras } = setup;
  const overrides = kind ? setup.overrides[kind] : undefined;
  // windows Explore carried at the catalog's own were not fitted there: the experiment fits them (r39 app-real N1)
  const { settings: windowed, deep, shallow, fittedTo, reference, pending: windowsPending, fitError: windowsFitError, refit: refitWindows } = useDepthWindows(choice.settings, draft, !!analysis?.fits_windows, overrides, fromExplore(setup, kind, overrides).tuned, choice.params.find((p) => p.name === WINDOWS)?.default);
  // stacks the server cannot read or the analysis cannot measure: never counted, the run waits until they are left out;
  // each file once: a time-lapse measured time point by time point is one file
  const stackPaths = [...new Set(draft.conditions.flatMap((c) => c.stacks.map((st) => st.path)))];
  const { readable, known, unreadable, unfitPaths, notes: imagingSaid, duplicates, duplicatesPending, channelFiles, asks: imagingAsks, progress: stackProgress, imaging, images } = useStackChecks(stackPaths, windowed, analysis, draft);
  // stacks in it twice: Run waits until each is answered with a choice that can run
  const duplicateQuestion = useDuplicateQuestion(duplicates, draft);
  // structure sizes fitted to the readable stacks' pixels and field, said so (a smallest structure wider than the field, too); a fit (these or the depth windows', one analysis fits only one) that failed even asked again holds Run, and Fit again asks it
  const { settings: fitted, notes: sized, pending: sizesPending, fitError: sizesFitError, refit: refitSizes } = useFieldScale(windowed, draft, readable, !!analysis?.fits_field_scale, overrides, choice.params);
  // the first stack's channels, asked for once the server has read it: never of a file it cannot read
  const firstStack = stackPaths.find((p) => readable.has(p)) ?? null;
  const meta = useMeta(firstStack);
  const settingsChannels = useSettingsChannels(setup, firstStack, openDataset);
  const labelled = useSignalLabel(!!analysis?.fits_windows, fitted, meta.data?.channels, overrides, choice.params);
  // label images among the stacks: the run saves its objects as label images, so it can be scored against them
  const saved = useMemo(() => withSavedObjects(labelled, draft, choice.params, overrides), [labelled, draft, choice.params, overrides]);
  const samples = draft.conditions.flatMap((c) => c.stacks.filter((st) => st.role === ROLE.primary && known.has(st.path)).map((st) => st.path));
  // z-stacks of several slices compare their 2D shortcuts with 3D (the methods paper's Fig 4a), where the analysis offers
  // it; single planes cannot (`unavailable`: shown off, with why)
  // a time-lapse answer only while a stack has time points: never carried to another dataset (r15 Live/Dead R15-8)
  const { settings, unavailable } = useShortcutSettings(withTimeAnswer(saved.settings, imaging), choice.params, overrides, samples, imaging);
  const effectiveInput = inputDir ?? draft.folder;
  const check = useExperimentManifest({ manifestKind, analysis, settings, draft, titleEdit, extras, folder: effectiveInput });
  // depth from the first slice of a stack that starts above the gel: Experiment says so before the run
  // every sample known to be readable (by its header), not only those pictured so far: Run waits for all their checks
  const { above: aboveGel, checking: surfaceChecking } = useStartsAboveGel(samples, settings, !!analysis?.surface_check);

  // Live/Dead's channels, checked from the stacks' metadata: the run would refuse them stack by stack
  const liveDead = useLiveDeadCheck(onlyRead(draft, readable), settings, !!analysis?.checks_live_dead);
  // the analysis of the other shape (single 2D images, or z-stacks) is offered where only the files' shape stands in the way
  const mapped = useMemo(() => [...check.mapped, ...stackProblems(check.mapped, unreadableProblems(draft, unreadable, unfitPaths, analysis?.title, otherPlanesAnalysis(analyses, analysis)?.title)), ...liveDead.problems, ...channelFileProblems(draft, channelFiles.fields)], [check.mapped, draft, unreadable, unfitPaths, analysis, analyses, liveDead.problems, channelFiles.fields]);
  const out = useLeaveOut(draft, setup.dispatch, samplesNoun(analysis, samples, imaging), unusableReasons(unreadable, unfitPaths));
  const { leaveOutUnreadable, leaveOutPaths } = useLeaveOutFiles(draft, out.leaveOut, unreadable, unfitPaths);

  const plan = describeRun({
    analysis, sheetKind, draft: draftByImage(readableDraft(draft, unreadable), images), validation: check.validation, mapped, firstStack,
    // a depth range inside the slices each profile is normalised to reads the same for every sample: refused before the run
    settingProblems: [windowsFitError, sizesFitError, ...settingProblems(choice.params, settings), liveDead.setting, analysis?.fits_windows ? windowInReference(settings.auc_windows_um, reference) : null].filter((x): x is string => !!x),
    folderProblem: check.folderProblem, firstPlanes: analysis?.planes === "2d" ? (meta.data?.shape[1] ?? null) : null, // 2D coverage on a folder of z-stacks is warned of
  });
  // the channel check, of every stack known to be readable
  const explicit = Number.isInteger(settings.live_channel) && Number.isInteger(settings.dead_channel);
  // from the stacks' headers (seconds), and Run waits for it: a stack it would refuse is asked about first, never measured unasked
  const { notes: stackNotes, odd: oddChannels, pending: channelsPending } = useChannelCheck(onlyRead(draft, known), !!analysis?.checks_live_dead, explicit, analyses.find((a) => a.input === "folder")?.title ?? null);
  const channelNotes = useMemo(() => [...stackNotes, ...imagingSaid], [stackNotes, imagingSaid]); // and other pixel sizes or channels
  // a stack too large for this computer at these settings: Run says so, and how to fit it
  const memoryNote = useMemoryNote(analysis, meta.data?.path ?? null, settings);
  // several blanks short of their stacks, or of another size: one note per kind, each blank on request
  const blankNotes = useBlankCheck(onlyRead(draft, readable), blanksUsed && !!analysis?.blank_check);
  // files the run would measure as samples whose names look like blanks: Run asks about them first
  // a file Explore used as the blank where the experiment was tuned is suggested as one, never asked cold
  const blankAsk = blankQuestion(runStacks(draft), blanksUsed, controlName(draft), useExploreBlank(setup.tunedOn));
  // the conditions being filled again for another analysis: Run waits for them, and says so
  const blocked = updating ? "Updating the conditions…" : plan.blocked;
  // stacks left out because they cannot be read or measured: the run's record says so (incomplete), never a choice
  const skipped = useSkipped(draft.leftOut ?? [], analysis);
  const submit = useSubmitRun({ kind, blocked, manifestKind, manifest: check.manifest, title: check.title, outputDir: outputIn(check.title), settings, draft, analysis, channels: meta.data?.channels ?? [], skipped, windowsFittedUm: fittedTo });

  return {
    ...setup, ...choice, ...check, ...plan, ...submit,
    // every stack read (or said unreadable) and the copies looked for: never "ready" before
    checking: plan.checking || surfaceChecking || duplicatesPending || channelFiles.pending || pooledQuestion.pending || windowsPending || sizesPending || channelsPending || stackProgress.done < stackProgress.total,
    shallow, fitError: windowsFitError ?? sizesFitError, refit: windowsFitError ? refitWindows : refitSizes, stackProgress, openDataset, blocked, settings, mapped, images, unreadable, unfitPaths, out, leaveOutUnreadable, duplicateQuestion, pooledQuestion, leaveOutPaths, imagingAsks,
    analyses, fill, nesting, apply, meta, firstSlices: meta.isError ? null : meta.data?.shape[1], firstChannels: meta.isError ? null : meta.data?.shape[0], firstPicture: meta.data?.picture, settingsChannels, channelNotes: [...channelNotes, ...deep, ...sized, ...(saved.note ? [saved.note] : [])], oddChannels, memoryNote, blankNotes, aboveGel, blankAsk, outputBase, setOutputBase, effectiveInput,
    // "As tuned on …" only for the analysis tuned, and never once its settings are reset
    tuneHolds: tuneHolds(overrides, setup.tuned), tuneLine: tuneShown(setup.tunedOn, setup.tunedFor, kind, overrides),
    given: givenValues(choice.settings, [[windowed, "the stacks' depth"], [fitted, "the stacks' field"], [labelled, "the channel's name"], [saved.settings, "the label images"], [settings, "the stacks' slices"]], fromExplore(setup, kind, overrides).tuned, overrides, fromExplore(setup, kind, overrides).from), // what the app set: never a change
    // named as the run is: the folder, the run and its zip agree; the time-lapse setting only where a stack has time points (r14 walk-6 L11)
    // calibration: the pixel size and z-step every stack shares (or the run is given), for a size changed to the other unit
    noun: samplesNoun(analysis, samples, imaging), calibration: imagingCalibration(imaging, settings), channelAsk: channelAsk(choice.params, settings, settingsChannels), unavailable, outputPreview: outputIn(check.title), timeLapse: hasTimeLapse(imaging),
    // pickers start in the dataset open now (W65), else the experiment's own folder, else the first root
    startFolder: fillStart(openDataset, dataFolder(draft), firstRoot),
    showSheet: !!sheetKind && (setup.started || plan.counts.conditions > 0) && !choice.loading,
  };
}

export type Experiment = ReturnType<typeof useExperiment>;
