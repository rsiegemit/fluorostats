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
import { useBlankCheck, useChannelCheck } from "./useChannelCheck";
import { unreadableSentence, useUnreadable } from "./unreadable";
import { blankQuestion, runStacks } from "./blankQuestion";
import { namesLiveDead } from "@/lib/liveDeadDyes";

/** Everything the Experiment workspace shows and does: the experiment being set up, the
    analysis chosen for it, whether it can run, and running it. `firstRoot` is where
    pickers start before any stack has been chosen. */
export function useExperiment(catalog: Analysis[] | undefined, firstRoot: string | null) {
  const setup = useExperimentSetup();
  const fill = useFillFromFolder(setup);
  const { open, apply } = useOpenManifest(setup);
  useUrlSource(fill, open);
  const [outputBase, setOutputBase] = useState<string | null>(null);
  const { draft, inputDir, titleEdit, extras } = setup;

  const analyses = useMemo(() => catalog ?? [], [catalog]);
  // before an analysis is chosen, the first stack's channel names may suggest one
  const firstDrafted = draft.conditions.find((c) => c.stacks.length)?.stacks[0]?.path ?? null;
  const firstNames = useMeta(setup.analysisId ? null : firstDrafted).data?.channels.map((c) => c.name) ?? [];
  const choice = useAnalysisChoice(analyses, setup, namesLiveDead(firstNames) ? "viability" : null);
  const { analysis, kind, manifestKind, blanksUsed, settings } = choice;
  const check = useExperimentManifest({ manifestKind, analysis, settings, draft, titleEdit, extras });

  const folderInputs = useFolderInputs(manifestKind ? null : (inputDir ?? draft.folder), analysis?.id);
  // the channels the settings list: the first stack's, of the experiment or of the folder a folder analysis reads
  const firstStack = manifestKind ? (draft.conditions.find((c) => c.stacks.length)?.stacks[0]?.path ?? null) : folderInputs.first;
  const meta = useMeta(firstStack);
  // depth from the first slice of a stack that starts above the gel: Experiment says so before the run
  const samples = draft.conditions.flatMap((c) => c.stacks.filter((st) => st.role === "primary").map((st) => st.path));
  const aboveGel = useStartsAboveGel(samples, settings, kind === "depth");
  const effectiveInput = inputDir ?? draft.folder;
  // 2D coverage reads single-plane images: the first stack's planes say whether the folder holds z-stacks
  const firstMeta = analysis?.id === "quant2d" ? meta : null;

  const plan = describeRun({
    analysis, manifestKind, blanksUsed, draft, validation: check.validation, mapped: check.mapped, folderInputs, effectiveInput,
    settingProblems: settingProblems(choice.params, settings),
    firstPlanes: firstMeta?.data?.shape[1] ?? null,
  });
  const channels = meta.data?.channels ?? [];
  // files the server cannot read: the footer says so beside "Ready", not only each condition
  const cantRead = unreadableSentence(useUnreadable(manifestKind ? draft.conditions.flatMap((c) => c.stacks.map((st) => st.path)) : []));
  const channelNotes = [...useChannelCheck(draft, manifestKind), ...(cantRead ? [cantRead] : [])];
  // several blanks short of their stacks, or of another size: one note per kind, each blank on request
  const blankNotes = useBlankCheck(draft, manifestKind, blanksUsed);
  // files the run would measure as samples whose names look like blanks: Run asks about them first
  const blankAsk = blankQuestion(runStacks(draft, !!manifestKind, folderInputs.paths, String(settings.condition_from ?? "parent")));
  const submit = useSubmitRun({ kind, blocked: plan.blocked, manifestKind, manifest: check.manifest, title: check.title, outputBase, input: effectiveInput, settings, draft, analysis, channels, conditions: folderInputs.names });

  return {
    ...setup, ...choice, ...check, ...plan, ...submit,
    analyses, fill, apply, meta, channelNotes, blankNotes, aboveGel, blankAsk, outputBase, setOutputBase, effectiveInput,
    tuneHolds: tuneHolds(kind ? setup.overrides[kind] : undefined, setup.tuned),
    outputPreview: outputBase && kind ? joinPath(outputBase, outputFolderName(kind, check.today, check.previewSuffix)) : null,
    startFolder: dataFolder(draft) ?? firstRoot,
    showSheet: !!manifestKind && (setup.started || plan.counts.conditions > 0) && !setup.loading,
  };
}

export type Experiment = ReturnType<typeof useExperiment>;
