import { useEffect, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { useAnalyses, useHealth, useMeta } from "@/api/hooks";
import type { Analysis, ChannelInfo, StackMeta } from "@/api/types";
import { useApp } from "@/app/store";
import { Button, Notice, Section, Skeleton, Tooltip, defaultValues } from "@/components";
import { methodsParagraph } from "@/lib/analyses";
import { defaultAnalysis } from "@/lib/defaultAnalysis";
import { stackDepthUm, withDepthWindows } from "@/lib/aucWindows";
import { fieldOf, sizeNotes, withFieldScale } from "@/lib/domainScale";
import { basename, fileStem } from "@/lib/format";
import { setPixelUnits } from "@/lib/metrics";
import { uncalibratedAxes } from "@/features/viewer/maths";
import { AnalysisPicker } from "./AnalysisPicker";
import { useAnalyze } from "./analyzeStore";
import { MethodsNote } from "./MethodsNote";
import { analyzeRecord } from "./methods";
import { PreviewHeader } from "./PreviewHeader";
import { buildPreviewRequest, stackMismatch } from "./requests";
import { PreviewSurfaceHint } from "./SurfaceHint";
import { ResultsSection } from "./ResultsSection";
import { RegionNote } from "./RegionNote";
import { RunCost } from "./RunCost";
import { SettingsSection } from "./SettingsSection";
import { uniqueWarnings } from "./labels";
import { previewErrorText } from "./errors";
import { useAnalysisPreview } from "./useAnalysisPreview";
import { useBlankChoice } from "./useBlankChoice";
import { usePreviewChange } from "./usePreviewChange";
import { usePreviewBudget, withRegion } from "./usePreviewBudget";
import { usePreviewKey } from "./usePreviewKey";
import "./devHooks";
import s from "./AnalyzePanel.module.css";
import { APP_NAME } from "@/lib/appName";

/** The inspector's Analyze tab: choose an analysis, tune it live on the open stack. */
export function AnalyzePanel() {
  const stackPath = useApp((st) => st.stackPath);
  const analyses = useAnalyses();

  if (!stackPath) {
    return <p className={`${s.pad} ${s.empty}`}>Open a stack from the library to analyse it here.</p>;
  }
  if (analyses.isPending) {
    return (
      <div className={s.pad}>
        <div className={s.loading} role="status">
          <span className="visually-hidden">Loading analyses</span>
          {[0, 1, 2, 3, 4].map((i) => (
            <Skeleton key={i} height={22} />
          ))}
        </div>
      </div>
    );
  }
  if (analyses.isError || !analyses.data?.length) {
    return (
      <div className={s.pad}>
        <Notice tone="error" title="The list of analyses could not be loaded">
          {analyses.error instanceof Error ? `${analyses.error.message}. ` : ""}Check that {APP_NAME} is still running, then reload the page.
        </Notice>
      </div>
    );
  }
  return <Analyze stackPath={stackPath} analyses={analyses.data} />;
}

/** Whose numbers these are: the first pane's when comparing, and the run's settings when opened from a result. */
function TopNotes({ comparing, stackPath, fromRunName, blanks }: { comparing: boolean; stackPath: string; fromRunName: string | null; blanks: number }) {
  return (
    <>
      {comparing && <p className={s.comparing}>On {fileStem(basename(stackPath))}, the first pane</p>}
      {fromRunName !== null && (
        <p className={s.comparing}>
          Settings from run {fromRunName}
          {blanks > 1 && `; background: the mean of its ${blanks} blanks, as the run subtracted it`}
        </p>
      )}
    </>
  );
}

/** The analysis's default settings for the open stack: a depth preview's AUC windows fit its depth (`withDepthWindows`),
    structure sizes its pixels and field (`withFieldScale`). */
const stackDefaults = (analysis: Analysis, meta: StackMeta | undefined) =>
  withFieldScale(withDepthWindows(defaultValues(analysis.params), meta ? stackDepthUm(meta) : null), meta ? fieldOf(meta) : null);
/** Each channel's name at its index ("" where the stack names none). */
const namesByIndex = (channels: readonly ChannelInfo[]) => Array.from({ length: channels.length }, (_, i) => channels.find((c) => c.index === i)?.name ?? "");

/** Whether the open stack records no pixel size: it is measured in pixels, and every unit shown says so while it is open, as a run of it does. */
function useStackUnits(meta: StackMeta | undefined): boolean {
  const uncalibrated = !!meta && uncalibratedAxes(meta.voxel_size_source).has("x");
  setPixelUnits(uncalibrated);
  useEffect(() => () => setPixelUnits(false), []);
  return uncalibrated;
}

function Analyze({ stackPath, analyses }: { stackPath: string; analyses: Analysis[] }) {
  const navigate = useNavigate();
  const setPendingRun = useApp((st) => st.setPendingRun);
  const comparing = useApp((st) => st.compare.length > 1);
  const meta = useMeta(stackPath);
  const health = useHealth();

  const { analysis: chosen, setAnalysis, values: allValues, setValues, blanks, setBlank, fromRun } = useAnalyze();
  const analysis = analyses.find((a) => a.id === chosen) ?? defaultAnalysis(analyses, meta.data?.shape[1] ?? null, meta.data?.channels.map((c) => c.name))!;
  const id = analysis.id;
  const values = useMemo(() => allValues[id] ?? stackDefaults(analysis, meta.data), [allValues, id, analysis, meta.data]);
  const onChange = (name: string, v: unknown) => setValues(id, { ...values, [name]: v });

  const { folder, blank, blankSettled } = useBlankChoice(stackPath, analysis.uses_blank, blanks);
  // a stack too large for this computer is previewed on a central region (`RegionNote` says so)
  const budget = usePreviewBudget(analysis, values, stackPath);
  // opened from a run whose condition had several blanks: their mean, as the run subtracted it (until the blank is changed here)
  const ofRun = fromRun?.analysis === id && fromRun.stack === stackPath ? fromRun : null;
  const runBlanks = ofRun?.blanks ?? [];
  const mismatch = stackMismatch(analysis, basename(stackPath), meta.isError ? null : meta.data?.shape[1], meta.data?.shape[0]);
  const request = withRegion(blankSettled && budget.settled && mismatch === null ? buildPreviewRequest(analysis, values, stackPath, blank, runBlanks) : null, budget.region);
  const preview = useAnalysisPreview(request, `${stackPath}\n${id}`, analysis, budget.seconds);
  const change = usePreviewChange(id, preview.result, preview.resultRequest, analysis.params);
  usePreviewKey(preview.update, analysis.previewable);

  const uncalibrated = useStackUnits(meta.data) ? stackPath : null;
  const record = analyzeRecord(analysis, values, { channelNames: namesByIndex(meta.data?.channels ?? []), blank, version: health.data?.version ?? null, result: preview.result, uncalibrated });
  const methods = methodsParagraph(record, analyses);
  const warnings = uniqueWarnings(preview.result?.out.warnings, meta.data?.warnings, sizeNotes(analysis.params, defaultValues(analysis.params), values, meta.data ? fieldOf(meta.data) : null));
  const error = mismatch ?? (preview.error ? previewErrorText(preview.error, analysis.params, [stackPath, blank ?? ""]) : null);
  const paused = !blankSettled ? "Waiting for the folder listing" : !budget.settled ? "Checking the size of the stack" : null;

  const runOnExperiment = () => {
    setPendingRun({ analysis: id, settings: analysis.uses_blank ? { ...values, blank } : values, stackPath });
    navigate("/experiment");
  };

  return (
    <div className={s.panel}>
      <div className={s.top}>
        <AnalysisPicker analyses={analyses} value={id} onChange={setAnalysis} slices={meta.data?.shape[1]} channels={meta.data?.shape[0]} />
        <TopNotes comparing={comparing} stackPath={stackPath} fromRunName={ofRun?.name ?? null} blanks={runBlanks.length} />
        {analysis.previewable && <PreviewHeader id={id} preview={preview} error={error} paused={paused} change={change} />}
        <RegionNote budget={budget} analysis={analysis} />
      </div>
      <SettingsSection analysis={analysis} values={values} onChange={onChange} stackPath={stackPath} blank={blank} onBlankChange={(p) => setBlank(folder, p)} channels={meta.data?.channels} onReset={() => setValues(id, stackDefaults(analysis, meta.data))} />
      {id === "depth" && <PreviewSurfaceHint out={preview.result?.out} stack={stackPath} surface={values.surface} onDetect={() => onChange("surface", "detect")} />}
      <ResultsSection analysis={analysis} preview={preview} warnings={warnings} failed={!!error} requested={!!request} meta={meta.data} />
      <Section title="Methods">
        <MethodsNote text={methods} />
      </Section>
      <div className={s.foot}>
        <RunCost kind={id} estimate={budget.estimate} />
        <Tooltip content="These settings, on every stack of the experiment: choose its conditions next, then run" placement="top">
          <Button variant="primary" onClick={runOnExperiment} className={s.run} data-command="run">
            Set up the experiment
          </Button>
        </Tooltip>
      </div>
    </div>
  );
}
