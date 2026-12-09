import { useMemo } from "react";
import type { Analysis } from "@/api/types";
import type { SettingValues } from "@/components";
import { figureSeriesHex } from "@/lib/color";
import { buildManifest, type ManifestKind } from "./manifest";
import type { Draft } from "./model";
import { dataFolder, shortSuffix } from "./naming";
import { defaultRunTitle } from "@/lib/runName";
import { localProblems, mapProblems } from "./problems";
import { useValidation } from "./useValidation";

interface ManifestInputs {
  manifestKind: ManifestKind | null;
  analysis: Analysis | undefined;
  settings: SettingValues;
  draft: Draft;
  titleEdit: string | null;
  extras: Record<string, unknown>;
}

/** The manifest the draft builds, whether the server would run it, and its problems mapped onto conditions. */
export function useExperimentManifest({ manifestKind, analysis, settings, draft, titleEdit, extras }: ManifestInputs) {
  const today = useMemo(() => new Date(), []);
  // The preview of the output folder keeps one suffix; each run gets a fresh name.
  const previewSuffix = useMemo(() => shortSuffix(), []);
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

  return { today, previewSuffix, title, manifest, validation, mapped };
}
