import { useMemo } from "react";
import type { Analysis } from "@/api/types";
import type { SettingValues } from "@/components";
import { figureSeriesHex } from "@/lib/color";
import { buildManifest, isManifestAnalysis, type ManifestKind } from "./manifest";
import { useFolderMissing } from "./useFolderMissing";
import { dataFolder } from "./naming";
import { defaultRunTitle } from "@/lib/runName";
import { localProblems, mapProblems } from "./problems";
import { useValidation } from "./useValidation";
import type { Draft } from "./draft";

interface ManifestInputs {
  manifestKind: ManifestKind | null;
  analysis: Analysis | undefined;
  settings: SettingValues;
  draft: Draft;
  titleEdit: string | null;
  extras: Record<string, unknown>;
  /** The data folder a folder analysis reads. */
  folder: string | null | undefined;
}

/** The manifest the draft builds, whether the server would run it, and its problems mapped onto conditions; for a folder
    analysis (which the server does not check before it runs), why its data folder cannot be read now. */
export function useExperimentManifest({ manifestKind, analysis, settings, draft, titleEdit, extras, folder }: ManifestInputs) {
  const title = titleEdit ?? (analysis ? defaultRunTitle(analysis.id, analysis.title, dataFolder(draft)) : "");
  // matplotlib draws on white: the figure palette, not the screen's colours lifted for dark
  const colors = useMemo(() => figureSeriesHex(), []);

  const manifest = useMemo(
    () => (manifestKind && analysis ? buildManifest({ kind: manifestKind, analysis, draft, settings, title, colors, extras }) : null),
    [manifestKind, analysis, draft, settings, title, colors, extras],
  );
  const local = useMemo(() => (manifestKind ? localProblems(draft) : []), [manifestKind, draft]);
  const validation = useValidation(manifestKind, manifest, local);
  const mapped = useMemo(() => mapProblems(validation.problems, draft), [validation.problems, draft]);

  const folderProblem = useFolderMissing(folder, !!analysis && !isManifestAnalysis(analysis));

  return { title, manifest, validation, mapped, folderProblem };
}
