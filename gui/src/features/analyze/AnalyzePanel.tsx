import { useEffect, useMemo, useRef, type ReactNode } from "react";
import { ExplorePlanes } from "./PlanesQuestion";
import { useNavigate } from "react-router-dom";
import { useAnalyses, useDataset, useHealth, useMeta } from "@/api/hooks";
import type { Analysis, ChannelInfo, PreviewEstimate, StackMeta } from "@/api/types";
import { useApp } from "@/app/store";
import { Button, FocusHelpLine, FocusHelpProvider, Notice, Section, Skeleton, Tooltip, defaultValues, type SettingValues } from "@/components";
import { methodsParagraph } from "@/lib/analyses";
import { pyG } from "@/lib/windows";
import { WINDOWS, fittedWindowsNote } from "@/lib/aucWindows";
import { fieldOf, sizeNotes } from "@/lib/domainScale";
import { basename, fileStem, stopped } from "@/lib/format";
import { depthUnitsOf, type PixelUnits, shownUnits } from "@/lib/metrics";
import { metaCalibration } from "@/lib/calibration";
import { usePixelUnits } from "@/lib/usePixelUnits";
import { useDefaultAnalysis } from "@/features/experiment/useDefaultAnalysis";
import { useDatasetOf } from "@/features/jobs/useTreeStacks";
import { missingAxesOf } from "@/features/viewer/maths";
import { AnalysisPicker } from "./AnalysisPicker";
import { useAnalyze } from "./analyzeStore";
import { MethodsNote } from "./MethodsNote";
import { analyzeRecord, previewChannels } from "./methods";
import { PreviewHeader } from "./PreviewHeader";
import { buildPreviewRequest, dyeMismatch, stackMismatch } from "./requests";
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
import { PLACEHOLDER } from "@/features/results/chartMargins";
import { carriedSettings, exploreGiven, exploreParams, stackDefaults, useFittedDefaults } from "./exploreDefaults";
import { withoutFlatShortcuts } from "@/features/experiment/shortcuts2d";
import { isBlankName } from "@/lib/names";
import { NO_PRESET, PRESET } from "@/api/presets";

/** The inspector's Analyze tab: choose an analysis, tune it live on the open stack. */
export function AnalyzePanel() {
  const stackPath = useApp((st) => st.stackPath);
  const analyses = useAnalyses();

  if (!stackPath) {
    return <p className={`${s.pad} ${s.empty}`}>Open a stack from the library to analyse it here.</p>;
  }
  if (analyses.isPending) return <Loading label="Loading analyses" />;
  if (analyses.isError || !analyses.data?.length) {
    return (
      <div className={s.pad}>
        <Notice tone="error" title="The list of analyses could not be loaded">
          {analyses.error instanceof Error ? `${stopped(analyses.error.message)} ` : ""}Check that {APP_NAME} is still running, then reload the page.
        </Notice>
      </div>
    );
  }
  return <Opening stackPath={stackPath} analyses={analyses.data} />;
}

function Loading({ label }: { label: string }) {
  return (
    <div className={s.pad}>
      <div className={s.loading} role="status">
        {/* said in words as well as announced: a slow stack leaves the panel waiting for seconds */}
        <p className={s.loadingNote}>{label}</p>
        {[0, 1, 2, 3, 4].map((i) => (
          <Skeleton key={i} height={PLACEHOLDER.settingRow} />
        ))}
      </div>
    </div>
  );
}

/** The analysis shown: settled once per dataset (`settleAnalysis`): the one chosen for the open stack's dataset, else the
    data's default (`useDefaultAnalysis`) when the stack and its folder have been read; then kept, so another stack of
    the same dataset never swaps it, while another dataset opens on its own. */
function Opening({ stackPath, analyses }: { stackPath: string; analyses: Analysis[] }) {
  // the dataset once the engine has said it (or could not, also while it is asked again after): before, it may name another folder
  const engine = useDataset(stackPath);
  const datasetOf = useDatasetOf(stackPath);
  const dataset = engine.isPending && !engine.errorUpdateCount ? null : datasetOf;
  const { analysis: shown, owner, claim, chosenFor, settleAnalysis, renameOwner } = useAnalyze();
  // the folder that stood in for this stack's dataset while the engine could not say it (`DatasetNote`'s Retry may then)
  const standIn = useRef<{ stack: string; dataset: string } | null>(null);
  if (dataset && !engine.data && engine.errorUpdateCount) standIn.current = { stack: stackPath, dataset };
  const settling = !!dataset && !(shown && (owner === dataset || claim)) && !chosenFor[dataset];
  const opening = useDefaultAnalysis(analyses, settling ? stackPath : null).analysis;
  useEffect(() => {
    // the same stack's dataset found at last: what was tuned on the stand-in is kept, not dropped as for another dataset
    const was = standIn.current;
    if (!engine.data || !was || was.stack !== stackPath) return;
    standIn.current = null;
    renameOwner(was.dataset, engine.data.path);
  }, [engine.data, stackPath, renameOwner]);
  useEffect(() => {
    if (dataset) settleAnalysis(dataset, opening?.id ?? null);
  }, [dataset, opening, settleAnalysis]);
  const analysis = owner === dataset ? analyses.find((a) => a.id === shown) : undefined;
  if (!analysis) return <Loading label="Reading the stack to choose an analysis" />;
  // the help of the setting the keyboard is on is said in a line at the panel's foot (`FocusHelpLine`, in `Foot`)
  return (
    <FocusHelpProvider>
      <Analyze stackPath={stackPath} analyses={analyses} analysis={analysis} />
    </FocusHelpProvider>
  );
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

/** The stack's own folder stands in for its dataset while the engine cannot say it (`useDatasetOf`): the title, the stack
    count and the default analysis's sample are of that folder alone, so it is said, with a way to ask again. */
function DatasetNote({ stackPath }: { stackPath: string }) {
  const engine = useDataset(stackPath);
  if (engine.data || !engine.errorUpdateCount) return null;
  return (
    <p className={s.comparing}>
      Couldn’t read the whole dataset; showing this folder only.{" "}
      <Button size="sm" variant="quiet" disabled={engine.isFetching} onClick={() => void engine.refetch()}>
        Retry
      </Button>
    </p>
  );
}

/** The catalog's AUC windows of `analysis`, or undefined for an analysis without them. */
/** Where windows fitted to a folder came from, as "Set from …" says it. */
const windowsFrom = (depthUm: number) => shownUnits(`the shallowest stack in this folder (${pyG(depthUm)} µm)`);
const catalogWindows = (analysis: Analysis) => analysis.params.find((p) => p.name === "auc_windows_um")?.default;
/** Each channel's name at its index ("" where the stack names none). */
const namesByIndex = (channels: readonly ChannelInfo[]) => Array.from({ length: channels.length }, (_, i) => channels.find((c) => c.index === i)?.name ?? "");

/** How the open stack's units show while it is open, as a run of it shows them: in pixels when it records no pixel size.
    An analysis of depth (`depthwise`) measures along z, so its z-step is the size that counts: its depth is in slices when
    the z-step is missing (`depthUnitsOf`), whatever the in-plane size. */
function useStackUnits(meta: StackMeta | undefined, depthwise = false): PixelUnits {
  const missing = meta ? missingAxesOf(meta) : new Set<string>();
  const units = depthwise ? depthUnitsOf(missing) : missing.has("x");
  usePixelUnits(units);
  return units;
}

/** How long a preview should take by the stack's size (`seconds`, of the default settings: `budget.py`); none for a
    preset's settings, which can take minutes where the defaults take seconds (HT-29 with Dense nuclei: 3 min, "about 10 s left"). */
const sizeGuess = (values: SettingValues, seconds: number | null) => (values[PRESET] !== undefined && values[PRESET] !== NO_PRESET ? null : seconds);

/** Whether any setting differs from the stack's own. */
const movedFrom = (values: SettingValues, own: SettingValues) => Object.keys({ ...own, ...values }).some((n) => JSON.stringify(values[n]) !== JSON.stringify(own[n]));

/** These settings to Experiment, marked changed when they differ from the stack's own (`own`). */
function useRunOnExperiment(analysis: Analysis, values: SettingValues, stackPath: string, blank: string | null, own: SettingValues) {
  const navigate = useNavigate();
  const setPendingRun = useApp((st) => st.setPendingRun);
  const setFillOnArrival = useApp((st) => st.setFillOnArrival);
  return () => {
    // the 2D shortcuts left off are not carried: the experiment's stacks decide them (r14 paper L4)
    const carried = carriedSettings(values, own);
    setPendingRun({ analysis: analysis.id, settings: analysis.uses_blank ? { ...carried, blank } : carried, stackPath, changed: movedFrom(values, own) });
    // the button sets the experiment up: an empty one fills from the dataset at hand, not a choice of three (r13 walk-1 M-g)
    setFillOnArrival(true);
    navigate("/experiment");
  };
}

/** Said in place of a preview when the open stack is a blank (subtracted from the dye stacks, never measured: its own
    preview would only fail to normalise). */
const BLANK_OPEN = "This is a blank: it is subtracted from the dye stacks, not measured. Open a dye stack to see its profile.";

function Analyze({ stackPath, analyses, analysis }: { stackPath: string; analyses: Analysis[]; analysis: Analysis }) {
  const comparing = useApp((st) => st.compare.length > 1);
  const meta = useMeta(stackPath);
  const health = useHealth();

  const { setAnalysis, values: allValues, seeded, setValues, blanks, setBlank, fromRun } = useAnalyze();
  const id = analysis.id;
  const { folderDepth, fitted, settled: fitSettled } = useFittedDefaults(analysis, meta.data, stackPath, catalogWindows(analysis) !== undefined);
  const values = useMemo(() => allValues[id] ?? { ...stackDefaults(analysis, meta.data, fitted), ...seeded[id] }, [allValues, seeded, id, analysis, meta.data, fitted]);
  const onChange = (name: string, v: unknown) => setValues(id, { ...values, [name]: v });

  const { folder, blank, group, averaged, blankSettled, blankWait } = useBlankChoice(stackPath, analysis.uses_blank, !!analysis.several_blanks, blanks);
  // a stack too large for this computer is previewed on a central region (`RegionNote` says so)
  const budget = usePreviewBudget(analysis, values, stackPath);
  // opened from a run whose condition had several blanks: their mean, as the run subtracted it (until the blank is changed here)
  const ofRun = fromRun?.analysis === id && fromRun.stack === stackPath ? fromRun : null;
  // else, until one is chosen, the folder's blanks that go with the stack, averaged as the Experiment's run of it would (r29 real-data E1)
  const runBlanks = ofRun?.blanks ?? (averaged ? group : []);
  const shapeMismatch = stackMismatch(analysis, basename(stackPath), meta.isError ? null : meta.data?.shape[1], meta.data?.shape[0], meta.data?.picture);
  // a viability of stains that are none is never computed: why is said instead (r14 walk-2 L-c)
  const mismatch = shapeMismatch === null && meta.data ? dyeMismatch(analysis, basename(stackPath), namesByIndex(meta.data.channels), values) : shapeMismatch;
  const ownBlank = analysis.uses_blank && isBlankName(stackPath);
  const request = withRegion(blankSettled && budget.settled && folderDepth.settled && fitSettled && mismatch === null && !ownBlank ? buildPreviewRequest(analysis, values, stackPath, blank, runBlanks) : null, budget.region);
  const preview = useAnalysisPreview(request, `${stackPath}\n${id}`, analysis, sizeGuess(values, budget.seconds), meta.data ? { slices: meta.data.shape[1], zStepUm: meta.data.voxel_size_um[0] } : null);
  const change = usePreviewChange(id, preview.result, preview.resultRequest, analysis.params);
  usePreviewKey(preview.update, analysis.previewable);

  const uncalibrated = useStackUnits(meta.data, !!analysis.fits_windows) ? stackPath : null;
  const record = analyzeRecord(analysis, values, { channelNames: namesByIndex(meta.data?.channels ?? []), blank, blanks: runBlanks, version: health.data?.version ?? null, result: preview.result, uncalibrated, missingAxes: meta.data ? [...missingAxesOf(meta.data)] : undefined, slices: meta.data?.shape[1] ?? null });
  // a stack of no more slices than the reference: its reference is shorter, as a run says (r14 ood L8)
  const methods = methodsParagraph(record, analyses, undefined, [], { fewestSlices: meta.data?.shape[1] ?? null, channelsUsed: previewChannels(analysis, preview.result) });
  // a preview's notes hold the stack's own (the server seeds them from the stack's), less the kinds the analysis raised again in its own words:
  // the stack's beside them would say the calibration twice, once for a z-stack and once for the 2D image
  // a stack gone missing keeps none of the notes of the one that was there (r35 real-data N4)
  const warnings = meta.isError ? [] : uniqueWarnings(preview.result ? preview.result.out.warnings : meta.data?.warnings, sizeNotes(analysis.params, defaultValues(analysis.params), fitted ?? defaultValues(analysis.params), values, meta.data ? fieldOf(meta.data) : null).map(shownUnits));
  const error = mismatch ?? (preview.error ? previewErrorText(preview.error, analysis.params, [stackPath, blank ?? ""]) : null);
  const paused = !blankSettled ? blankWait : !budget.settled ? "Checking the size of the stack" : !folderDepth.settled ? "Reading how deep the folder's stacks reach" : !fitSettled ? "Fitting the settings to the stack" : null;
  // windows fitted to the folder's shallowest stack say so, never "Set from the stack" open beside a deeper one (r13 paper N20)
  const windowsNote = shownUnits(fittedWindowsNote(catalogWindows(analysis), fitted?.[WINDOWS] ?? catalogWindows(analysis), values, folderDepth.depthUm) ?? "");
  const runOnExperiment = useRunOnExperiment(analysis, values, stackPath, blank, stackDefaults(analysis, meta.data, fitted));

  return (
    <div className={s.panel}>
      {/* tabIndex -1: not a tab stop of its own in Firefox; its controls are (a11y A12) */}
      <div className={s.scroll} tabIndex={-1}>
      <div className={s.top}>
        <AnalysisPicker analyses={analyses} value={id} onChange={setAnalysis} slices={meta.data?.shape[1]} channels={meta.data?.shape[0]} picture={meta.data?.picture} />
        <TopNotes comparing={comparing} stackPath={stackPath} fromRunName={ofRun?.name ?? null} blanks={runBlanks.length} />
        <DatasetNote stackPath={stackPath} />
        <ExplorePlanes path={stackPath} meta={meta.data} analyses={analyses} analysis={analysis} choose={setAnalysis} />
        {/* a blank says one sentence: no readout of numbers it never has, no blank of its own, no empty Results (r13 walk-2 L13) */}
        {analysis.previewable && !ownBlank && <PreviewHeader id={id} preview={preview} error={error} paused={paused} change={change} />}
        {ownBlank && <p className={s.comparing}>{BLANK_OPEN}</p>}
        <RegionNote budget={budget} analysis={analysis} />
      </div>
      <SettingsSection analysis={withoutFlatShortcuts({ ...analysis, params: exploreParams(analysis, meta.data), ...(ownBlank && { uses_blank: false }) }, meta.data?.shape[1])} values={values} onChange={onChange} onApply={(set) => setValues(id, { ...values, ...set })} stackPath={stackPath} blank={blank} blankGroup={group} blankAveraged={averaged} onBlankChange={(p) => setBlank(folder, p)} channels={meta.data?.channels} timePoints={meta.data?.time_points} calibration={metaCalibration(meta.data, values)} given={exploreGiven(analysis, meta.data, fitted, windowsNote && folderDepth.depthUm !== null ? windowsFrom(folderDepth.depthUm) : null, WINDOWS)} onReset={() => setValues(id, stackDefaults(analysis, meta.data, fitted), false)} />
      <Gutter note={windowsNote} hint={analysis.surface_check ? <PreviewSurfaceHint out={preview.result?.out} stack={stackPath} surface={values.surface} onDetect={() => onChange("surface", "detect")} /> : null} />
      {!ownBlank && <ResultsSection analysis={analysis} preview={preview} warnings={warnings} failed={!!error} requested={!!request} meta={meta.data} />}
      {/* a paragraph of methods for numbers that are not there would describe nothing */}
      {!error && !ownBlank && (
        <Section title="Methods">
          <MethodsNote text={methods} />
        </Section>
      )}
      </div>
      <Foot kind={id} analysis={analysis} estimate={budget.estimate} planes={meta.data?.shape[1] ?? null} onRun={runOnExperiment} />
    </div>
  );
}

/** Notes on the settings, in the inspector's gutter, aligned with its other text. */
function Gutter({ note, hint }: { note: string; hint: ReactNode }) {
  return (
    <div className={s.gutter}>
      {note && <p className={s.comparing}>{note}</p>}
      {hint}
    </div>
  );
}

/** The panel's foot: what a run would cost, and the button that takes these settings to Experiment. */
function Foot({ onRun, ...cost }: { kind: string; analysis: Analysis; estimate: PreviewEstimate | null | undefined; planes: number | null; onRun: () => void }) {
  return (
    <div className={s.foot}>
      <FocusHelpLine className={s.focusHelp} />
      <RunCost {...cost} />
      <Tooltip content="These settings, on every stack of the experiment: choose its conditions next, then run" placement="top">
        <Button variant="primary" onClick={onRun} className={s.run} data-command="run">
          Set up the experiment
        </Button>
      </Tooltip>
    </div>
  );
}
