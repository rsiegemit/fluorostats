import { useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { useAnalyses, useHealth, useMeta } from "@/api/hooks";
import type { Analysis } from "@/api/types";
import { useApp } from "@/app/store";
import { Button, Notice, Section, Skeleton, Tooltip, defaultValues } from "@/components";
import { methodsParagraph } from "@/lib/analyses";
import { defaultAnalysis } from "@/lib/defaultAnalysis";
import { stackDepthUm, withDepthWindows } from "@/lib/aucWindows";
import { basename, fileStem } from "@/lib/format";
import { AnalysisPicker } from "./AnalysisPicker";
import { useAnalyze } from "./analyzeStore";
import { MethodsNote } from "./MethodsNote";
import { analyzeRecord } from "./methods";
import { PreviewHeader } from "./PreviewHeader";
import { buildPreviewRequest } from "./requests";
import { PreviewSurfaceHint } from "./SurfaceHint";
import { ResultsSection } from "./ResultsSection";
import { RunCost } from "./RunCost";
import { SettingsSection } from "./SettingsSection";
import { uniqueWarnings } from "./labels";
import { previewErrorText } from "./errors";
import { useAnalysisPreview } from "./useAnalysisPreview";
import { useBlankChoice } from "./useBlankChoice";
import { usePreviewChange } from "./usePreviewChange";
import { usePreviewKey } from "./usePreviewKey";
import "./devHooks";
import s from "./AnalyzePanel.module.css";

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
          {analyses.error instanceof Error ? `${analyses.error.message}. ` : ""}Check that FluoroStats is still running, then reload the page.
        </Notice>
      </div>
    );
  }
  return <Analyze stackPath={stackPath} analyses={analyses.data} />;
}

function Analyze({ stackPath, analyses }: { stackPath: string; analyses: Analysis[] }) {
  const navigate = useNavigate();
  const setPendingRun = useApp((st) => st.setPendingRun);
  const comparing = useApp((st) => st.compare.length > 1);
  const meta = useMeta(stackPath);
  const health = useHealth();

  const { analysis: chosen, setAnalysis, values: allValues, setValues, blanks, setBlank } = useAnalyze();
  const analysis = analyses.find((a) => a.id === chosen) ?? defaultAnalysis(analyses, meta.data?.shape[1] ?? null)!;
  const id = analysis.id;
  // the AUC windows of a depth preview fit the open stack (`withDepthWindows`) until the user sets them
  const defaults = useMemo(() => withDepthWindows(defaultValues(analysis.params), meta.data ? stackDepthUm(meta.data) : null), [analysis.params, meta.data]);
  const values = useMemo(() => allValues[id] ?? defaults, [allValues, id, defaults]);
  const onChange = (name: string, v: unknown) => setValues(id, { ...values, [name]: v });

  const { folder, blank, blankSettled } = useBlankChoice(stackPath, analysis.uses_blank, blanks);
  const request = blankSettled ? buildPreviewRequest(analysis, values, stackPath, blank) : null;
  const preview = useAnalysisPreview(request, `${stackPath}\n${id}`, analysis);
  const change = usePreviewChange(id, preview.result, preview.resultRequest, analysis.params);
  usePreviewKey(preview.update, analysis.previewable);

  const channels = meta.data?.channels ?? [];
  const channelNames = Array.from({ length: channels.length }, (_, i) => channels.find((c) => c.index === i)?.name ?? "");
  const record = analyzeRecord(analysis, values, { channelNames, blank, version: health.data?.version ?? null, result: preview.result });
  const methods = methodsParagraph(record, analyses);
  const warnings = uniqueWarnings(preview.result?.out.warnings, meta.data?.warnings);
  const error = preview.error ? previewErrorText(preview.error, analysis.params, [stackPath, blank ?? ""]) : null;
  const paused = !request ? "Waiting for the folder listing" : null;

  const runOnExperiment = () => {
    setPendingRun({ analysis: id, settings: analysis.uses_blank ? { ...values, blank } : values, stackPath });
    navigate("/experiment");
  };

  return (
    <div className={s.panel}>
      <div className={s.top}>
        <AnalysisPicker analyses={analyses} value={id} onChange={setAnalysis} />
        {/* side by side, the numbers here are still the open stack's alone: say which */}
        {comparing && <p className={s.comparing}>On {fileStem(basename(stackPath))}, the first pane</p>}
        {analysis.previewable && <PreviewHeader id={id} preview={preview} error={error} paused={paused} change={change} />}
      </div>
      <SettingsSection analysis={analysis} values={values} onChange={onChange} stackPath={stackPath} blank={blank} onBlankChange={(p) => setBlank(folder, p)} channels={meta.data?.channels} onReset={() => setValues(id, defaults)} />
      {id === "depth" && <PreviewSurfaceHint out={preview.result?.out} stack={stackPath} surface={values.surface} onDetect={() => onChange("surface", "detect")} />}
      <ResultsSection analysis={analysis} preview={preview} warnings={warnings} failed={!!error} requested={!!request} meta={meta.data} />
      <Section title="Methods">
        <MethodsNote text={methods} />
      </Section>
      <div className={s.foot}>
        <RunCost kind={id} />
        <Tooltip content="These settings, on every stack of the experiment: choose its conditions next, then run" placement="top">
          <Button variant="primary" onClick={runOnExperiment} className={s.run} data-command="run">
            Set up the experiment
          </Button>
        </Tooltip>
      </div>
    </div>
  );
}
