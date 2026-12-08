import clsx from "clsx";
import { useCallback, useEffect, useMemo, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { FlaskConical, Play } from "lucide-react";
import { useAnalyses, useFiles, useHealth, useMeta } from "@/api/hooks";
import type { Analysis, AnalysisId } from "@/api/types";
import { useApp } from "@/app/store";
import { Button, EmptyState, Notice, Section, SettingsForm, Skeleton, defaultValues } from "@/components";
import { basename, dirname } from "@/lib/format";
import { AnalysisPicker } from "./AnalysisPicker";
import { useAnalyze } from "./analyzeStore";
import { blankCandidates, resolveBlank } from "./blank";
import { BlankPicker } from "./BlankPicker";
import { MethodsNote } from "./MethodsNote";
import { methodsSentence } from "./methods";
import { PreviewStatus } from "./PreviewStatus";
import { buildPreviewRequest, hasPreview, settingProblems, usesBlank, type PreviewRequest } from "./requests";
import { DepthResults, DomainsResults, Quant3DResults } from "./Results";
import { liveReadout, uniqueWarnings } from "./labels";
import { LiveReadout } from "./LiveReadout";
import { overlayLabel } from "./overlayLabel";
import { previewErrorText } from "./errors";
import { usePreview, type PreviewResult } from "./usePreview";
import "./devHooks";
import s from "./AnalyzePanel.module.css";

/** The inspector's Analyze tab: choose an analysis, tune it live on the open stack. */
export function AnalyzePanel() {
  const stackPath = useApp((st) => st.stackPath);
  const analyses = useAnalyses();

  if (!stackPath) {
    return (
      <EmptyState icon={<FlaskConical size={20} strokeWidth={1.75} />} title="Open a stack to analyse it">
        Choose a stack in the library. Then pick an analysis here and adjust its settings while the result updates on your own data.
      </EmptyState>
    );
  }
  if (analyses.isPending) {
    return (
      <div className={s.pad}>
        <div className={s.loading} aria-label="Loading analyses">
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
  const setOverlay = useApp((st) => st.setOverlay);
  const setPendingRun = useApp((st) => st.setPendingRun);
  const meta = useMeta(stackPath);
  const health = useHealth();

  const { analysis: chosen, setAnalysis, values: allValues, setValues, blanks, setBlank } = useAnalyze();
  const analysis = analyses.find((a) => a.id === chosen) ?? analyses[0]!;
  const id = analysis.id;
  const values = useMemo(() => allValues[id] ?? defaultValues(analysis.params), [allValues, id, analysis.params]);
  const onChange = (name: string, v: unknown) => setValues(id, { ...values, [name]: v });

  // Blank: the folder's files, the user's choice or the suggested one.
  const folder = dirname(stackPath);
  const files = useFiles(usesBlank(id) ? folder : null);
  const candidates = useMemo(() => (files.data ? blankCandidates(files.data.entries, stackPath) : []), [files.data, stackPath]);
  const blank = usesBlank(id) ? resolveBlank(blanks[folder], candidates) : null;
  const blankSettled = !usesBlank(id) || files.isSuccess || files.isError;

  const problems = settingProblems(id, values);
  const request = blankSettled && problems.length === 0 ? buildPreviewRequest(id, values, stackPath, blank) : null;
  const scope = `${stackPath}\n${id}`;

  const onResult = useCallback(
    (r: PreviewResult, req: PreviewRequest) => {
      if (r.kind !== "domains" && r.kind !== "quant3d") return;
      // Keep the user's Display choices (shown, opacity) while the same analysis
      // re-previews; a new analysis or stack clears the overlay first, so they reset.
      const prev = useApp.getState().overlay;
      const same = prev?.analysis === r.kind ? prev : null;
      setOverlay({ previewId: r.out.id, analysis: r.kind, scale: r.out.scale, visible: same?.visible ?? true, ...(same?.opacity !== undefined && { opacity: same.opacity }), label: overlayLabel(req) ?? undefined });
    },
    [setOverlay],
  );
  const preview = usePreview(request, scope, onResult);

  // A different analysis: the old overlay no longer describes anything (opening a stack clears it already).
  const lastId = useRef<AnalysisId>(id);
  useEffect(() => {
    if (lastId.current !== id) setOverlay(null);
    lastId.current = id;
  }, [id, setOverlay]);

  const channelName = (i: number) => meta.data?.channels.find((c) => c.index === i)?.name;
  const methods = methodsSentence(analysis, values, { channelName, blankName: blank ? basename(blank) : null, version: health.data?.version ?? null });
  const warnings = uniqueWarnings(preview.result?.out.warnings, meta.data?.warnings);
  const error = preview.error ? previewErrorText(preview.error, analysis.params) : null;
  const seconds = preview.result?.out.seconds ?? null;

  const runOnExperiment = () => {
    setPendingRun({ analysis: id, settings: usesBlank(id) ? { ...values, blank } : values, stackPath });
    navigate("/experiment");
  };

  return (
    <div className={s.panel}>
      <div className={s.top}>
        <AnalysisPicker analyses={analyses} value={id} onChange={setAnalysis} />
      </div>
      {hasPreview(id) && (
        <div className={s.pinned}>
          <PreviewStatus startedAt={preview.startedAt} seconds={seconds} hasResult={!!preview.result} failed={!!error} onUpdate={preview.update} paused={problems.length ? "Paused until the settings can run" : !request ? "Waiting for the folder listing" : null} />
          <LiveReadout rows={liveReadout(id, preview.result?.out ?? null)} computing={preview.computing} />
        </div>
      )}
      {hasPreview(id) && error && (
        <div className={s.failure}>
          <Notice tone="error" title="The preview could not be computed">
            {error.message} {error.fix}
          </Notice>
        </div>
      )}

      <Section title="Settings">
        {usesBlank(id) && <BlankPicker stackPath={stackPath} value={blank} onChange={(p) => setBlank(folder, p)} />}
        <SettingsForm params={analysis.params} values={values} onChange={onChange} channels={meta.data?.channels} />
        {problems.map((p) => (
          <Notice key={p} tone="warn" title="This combination cannot run">
            {p}
          </Notice>
        ))}
      </Section>

      <Section title="Results">
        {!hasPreview(id) ? (
          <Notice tone="info" title="No live preview for this analysis yet">
            It runs on a whole experiment: set it up here, then choose Run on experiment to assign stacks to conditions.
          </Notice>
        ) : (
          <div className={clsx(s.results, preview.computing && preview.result && s.stale)} aria-busy={preview.computing}>
            {warnings.map((w) => (
              <Notice key={w} tone="warn">
                {w}
              </Notice>
            ))}
            {preview.result?.kind === "domains" && <DomainsResults out={preview.result.out} meta={meta.data} />}
            {preview.result?.kind === "quant3d" && <Quant3DResults out={preview.result.out} />}
            {preview.result?.kind === "depth" && <DepthResults out={preview.result.out} />}
            {!preview.result && !error && request && (
              <div className={s.loading} aria-label="Waiting for the first preview">
                {[0, 1, 2, 3, 4, 5].map((i) => (
                  <Skeleton key={i} height={16} />
                ))}
              </div>
            )}
          </div>
        )}
      </Section>

      <Section title="Methods">
        <MethodsNote text={methods} />
      </Section>

      <div className={s.foot}>
        <Button variant="primary" icon={<Play size={14} strokeWidth={1.75} aria-hidden="true" />} onClick={runOnExperiment} className={s.run}>
          Run on experiment
        </Button>
        <p className={s.footNote}>Uses these settings for every stack you assign to a condition.</p>
      </div>
    </div>
  );
}
