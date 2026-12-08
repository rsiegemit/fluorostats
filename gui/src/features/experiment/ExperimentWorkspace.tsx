import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import clsx from "clsx";
import { FolderInput as FolderInputIcon, PanelLeftClose, PanelLeftOpen, Plus, Save, X } from "lucide-react";
import { api, ApiError } from "@/api/client";
import { keys, useAnalyses, useMeta, useRoots } from "@/api/hooks";
import type { AnalysisId, Manifest } from "@/api/types";
import { Button, defaultValues, IconButton, Notice, Skeleton, type SettingValues } from "@/components";
import { useApp } from "@/app/store";
import { basename, dirname } from "@/lib/format";
import { FolderPicker } from "@/features/library/FolderPicker";
import { LibraryPanel } from "@/features/library/LibraryPanel";
import { ConditionBlock } from "./ConditionBlock";
import { seriesHex, seriesVar } from "./colors";
import { fillFromFolder } from "./fillFromFolder";
import { FolderInput, useFolderInputs } from "./FolderInput";
import { buildManifest, isManifestKind, loadManifest, type ManifestKind, resolveKind, usesBlanks, usesExtras } from "./manifest";
import { countDraft, emptyDraft, readiness, reducer } from "./model";
import { dataFolder, defaultSavePath, defaultTitle, joinPath, outputFolderName, shortSuffix } from "./naming";
import { localProblems, mapProblems } from "./problems";
import { type ChecklistItem, RunPanel } from "./RunPanel";
import { StartPanel } from "./StartPanel";
import { useValidation } from "./useValidation";
import s from "./ExperimentWorkspace.module.css";

/** Below this window width the library dock starts collapsed, leaving room for the conditions. */
const WIDE_LIBRARY = "(min-width: 1200px)";

/** The library dock's open state: follows the window width until the user toggles it. */
function useWideLibrary(): [boolean, (open: boolean) => void] {
  const query = useMemo(() => (typeof window !== "undefined" && window.matchMedia ? window.matchMedia(WIDE_LIBRARY) : null), []);
  const [open, setOpen] = useState(() => query?.matches ?? true);
  useEffect(() => {
    if (!query) return;
    const follow = (e: MediaQueryListEvent) => setOpen(e.matches);
    query.addEventListener("change", follow);
    return () => query.removeEventListener("change", follow);
  }, [query]);
  return [open, setOpen];
}

type SaveState ={ open: false } | { open: true; path: string; busy: boolean; done: string | null; error: string | null };

/** The Experiment workspace: conditions and their stacks on the left, the analysis,
    its settings and Run on the right. */
export function ExperimentWorkspace() {
  const catalog = useAnalyses();
  const roots = useRoots();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [search] = useSearchParams();
  const pendingRun = useApp((st) => st.pendingRun);
  const setFolderPath = useApp((st) => st.setFolderPath);
  const setPendingRun = useApp((st) => st.setPendingRun);

  const [draft, dispatch] = useReducer(reducer, undefined, emptyDraft);
  const [started, setStarted] = useState(false);
  const [analysisId, setAnalysisId] = useState<AnalysisId | null>(null);
  const [overrides, setOverrides] = useState<Partial<Record<AnalysisId, SettingValues>>>({});
  const [titleEdit, setTitleEdit] = useState<string | null>(null);
  const [extras, setExtras] = useState<Record<string, unknown>>({});
  const [outputBase, setOutputBase] = useState<string | null>(null);
  const [inputDir, setInputDir] = useState<string | null>(null);
  const [tunedOn, setTunedOn] = useState<string | null>(null);
  const [notes, setNotes] = useState<string[]>([]);
  const [loading, setLoading] = useState<string | null>(null);
  const [startError, setStartError] = useState<string | null>(null);
  const [refill, setRefill] = useState(false);
  const [save, setSave] = useState<SaveState>({ open: false });
  const [libraryOpen, setLibraryOpen] = useWideLibrary();
  const [kindChoice, setKindChoice] =useState<{ path: string; manifest: Manifest; choices: ManifestKind[] } | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string[]>([]);

  const analyses = useMemo(() => catalog.data ?? [], [catalog.data]);
  const analysis = analyses.find((a) => a.id === analysisId) ?? analyses[0];
  const kind = analysis?.id ?? null;
  const manifestKind = kind && isManifestKind(kind) ? kind : null;
  const blanksUsed = kind ? usesBlanks(kind) : true;

  // Arriving from Analyze: take its analysis and the settings tuned there, once.
  useEffect(() => {
    if (!pendingRun) return;
    setAnalysisId(pendingRun.analysis);
    setOverrides((o) => ({ ...o, [pendingRun.analysis]: { ...pendingRun.settings } }));
    setTunedOn(pendingRun.stackPath);
    setPendingRun(null);
  }, [pendingRun, setPendingRun]);

  const fill = useCallback(async (folder: string) => {
    setLoading(`Reading ${basename(folder)}…`);
    setStartError(null);
    try {
      const out = await fillFromFolder(folder);
      dispatch({ type: "load", draft: out.draft });
      setExtras({});
      setNotes(out.notes);
      setInputDir(folder);
      setFolderPath(folder);
      setStarted(true);
      if (!out.draft.conditions.length) setStartError(`${basename(folder)} has no stacks in it or in its sub-folders. Choose the folder that holds one sub-folder per condition.`);
    } catch (e) {
      setStartError(`Could not read ${basename(folder)}: ${(e as Error).message}`);
    } finally {
      setLoading(null);
    }
  }, [setFolderPath]);

  const apply = useCallback((manifest: Manifest, path: string, kind: ManifestKind) => {
    const loaded = loadManifest(manifest, dirname(path), kind);
    dispatch({ type: "load", draft: loaded.draft });
    setAnalysisId(loaded.kind);
    setOverrides((o) => ({ ...o, [loaded.kind]: loaded.settings }));
    setExtras(loaded.extras);
    setTitleEdit(loaded.title);
    setNotes([]);
    setKindChoice(null);
    setStarted(true);
  }, []);

  const open = useCallback(async (path: string) => {
    setLoading(`Opening ${basename(path)}…`);
    setStartError(null);
    setKindChoice(null);
    try {
      const { manifest } = await api.loadManifest(path);
      const found = await resolveKind(manifest, api.validateManifest);
      if ("kind" in found) apply(manifest, path, found.kind);
      else setKindChoice({ path, manifest, choices: found.choices });
    } catch (e) {
      setStartError(`Could not open ${basename(path)}: ${(e as Error).message}`);
    } finally {
      setLoading(null);
    }
  }, [apply]);

  // ?folder= fills from that folder; ?manifest= opens a saved experiment.
  const handled = useRef<string | null>(null);
  useEffect(() => {
    const key = search.toString();
    if (handled.current === key) return;
    handled.current = key;
    const folder = search.get("folder");
    const manifest = search.get("manifest");
    if (manifest) void open(manifest);
    else if (folder) void fill(folder);
  }, [search, fill, open]);

  const params = useMemo(() => analysis?.params ?? [], [analysis]);
  const settings = useMemo(() => ({ ...defaultValues(params), ...(kind ? overrides[kind] : {}) }), [params, overrides, kind]);
  const setSetting = (name: string, value: unknown) => kind && setOverrides((o) => ({ ...o, [kind]: { ...o[kind], [name]: value } }));

  const today = useMemo(() => new Date(), []);
  // The preview of the output folder keeps one suffix; each run gets a fresh name.
  const previewSuffix = useMemo(() => shortSuffix(), []);
  const title = titleEdit ?? (analysis ? defaultTitle(analysis.title, today) : "");
  const colors = useMemo(() => seriesHex(), []);

  const manifest = useMemo(
    () => (manifestKind ? buildManifest({ kind: manifestKind, draft, settings, title, colors, extras }) : null),
    [manifestKind, draft, settings, title, colors, extras],
  );
  const local = useMemo(() => (manifestKind ? localProblems(draft) : []), [manifestKind, draft]);
  const validation = useValidation(manifestKind, manifest, local);
  const mapped = useMemo(() => mapProblems(validation.problems, draft), [validation.problems, draft]);

  const firstStack = draft.conditions.find((c) => c.stacks.length)?.stacks[0]?.path ?? null;
  const meta = useMeta(manifestKind ? firstStack : null);
  const folderInputs = useFolderInputs(manifestKind ? null : (inputDir ?? draft.folder));
  const effectiveInput = inputDir ?? draft.folder;

  const counts = countDraft(draft);
  let blocked: string | null = null;
  let summary = "";
  if (!analysis) blocked = "Loading the analyses…";
  else if (manifestKind) {
    summary = readiness(draft, { blanks: blanksUsed, extras: usesExtras(manifestKind) });
    if (!counts.conditions) blocked = "Add a condition with stacks first.";
    else if (validation.state === "problems") blocked = `Fix the ${validation.problems.length === 1 ? "problem" : `${validation.problems.length} problems`} listed above to run.`;
    else if (validation.state === "error") blocked = `The experiment could not be checked: ${validation.message}`;
  } else {
    summary = folderInputs.pending ? "Counting stacks…" : `${folderInputs.stacks} ${folderInputs.stacks === 1 ? "stack" : "stacks"} in ${folderInputs.conditions} ${folderInputs.conditions === 1 ? "folder" : "folders"}`;
    if (!effectiveInput) blocked = "Choose the folder to analyse.";
    else if (!folderInputs.pending && !folderInputs.stacks) blocked = "The folder has no stacks or images to analyse.";
  }
  const checking = !!manifestKind && validation.state === "checking";

  const checklist: ChecklistItem[] = mapped.map((p, i) => {
    const c = draft.conditions.find((x) => x.id === p.conditionId);
    return { key: `${i}-${p.text}`, text: p.text, condition: c ? { id: c.id, name: c.name, color: seriesVar(c.color) } : undefined };
  });
  if (validation.state === "error") checklist.push({ key: "error", text: validation.message });

  const runCount = manifestKind ? counts.samples + counts.extras : folderInputs.stacks;
  const ignoredExtras = manifestKind && !usesExtras(manifestKind) ? counts.extras : 0;
  const runLabel = runCount ? `Run on ${runCount} ${runCount === 1 ? "stack" : "stacks"}` : "Run";
  const outputPreview = outputBase && kind ? joinPath(outputBase, outputFolderName(kind, today, previewSuffix)) : null;
  const startFolder = dataFolder(draft) ?? roots.data?.roots[0] ?? null;

  const run = async () => {
    if (!kind || blocked) return;
    setSubmitting(true);
    setSubmitError([]);
    const output_dir = outputBase ? joinPath(outputBase, outputFolderName(kind, new Date())) : null;
    try {
      const job = manifestKind
        ? await api.submitJob({ kind, label: title, manifest, output_dir })
        : await api.submitJob({ kind, label: title, input_dir: effectiveInput, params: settings, output_dir });
      void queryClient.invalidateQueries({ queryKey: keys.jobs });
      navigate(`/results?job=${encodeURIComponent(job.id)}`);
    } catch (e) {
      setSubmitError(e instanceof ApiError && e.problems.length ? mapProblems(e.problems, draft).map((p) => p.text) : [(e as Error).message]);
      setSubmitting(false);
    }
  };

  const doSave = async () => {
    if (!save.open || !manifestKind || !manifest) return;
    setSave({ ...save, busy: true, error: null, done: null });
    try {
      const out = await api.saveManifest(manifestKind, manifest, save.path);
      setSave({ ...save, busy: false, done: out.path, error: null });
      void queryClient.invalidateQueries({ queryKey: keys.files(dirname(out.path)) });
    } catch (e) {
      setSave({ ...save, busy: false, done: null, error: (e as Error).message });
    }
  };

  const jump = (id: string) => {
    const el = document.getElementById(`cond-${id}`);
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    el?.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
    el?.querySelector<HTMLInputElement>("input")?.focus({ preventScroll: true });
  };

  const showSheet = !!manifestKind && (started || counts.conditions > 0) && !loading;
  const tunedNotice = tunedOn && (
    <div className={s.tuned}>
      <Notice tone="info">Using the settings you tuned on {basename(tunedOn)}.</Notice>
      <IconButton size="sm" label="Dismiss" icon={<X size={14} strokeWidth={1.75} />} onClick={() => setTunedOn(null)} />
    </div>
  );

  return (
    <div className={clsx(s.workspace, libraryOpen && s.withLibrary)}>
      {libraryOpen ? (
        <aside className={s.library} aria-label="Library">
          <LibraryPanel headAction={<IconButton size="sm" label="Hide the library" icon={<PanelLeftClose size={14} strokeWidth={1.75} />} onClick={() => setLibraryOpen(false)} />} startFolder={effectiveInput} />
        </aside>
      ) : (
        <div className={s.libraryRail}>
          <IconButton size="sm" label="Show the library to drag stacks onto conditions" icon={<PanelLeftOpen size={14} strokeWidth={1.75} />} onClick={() => setLibraryOpen(true)} />
        </div>
      )}
      <section className={s.sheet} aria-label="Experiment">
        <header className={s.head}>
          <div className={s.titleBlock}>
            <input className={s.title} value={title} aria-label="Experiment title" placeholder="Experiment title" onChange={(e) => setTitleEdit(e.target.value)} />
            <span className={s.sub}>
              {manifestKind
                ? draft.folder
                  ? `From ${basename(draft.folder)}`
                  : "Conditions, their blanks and their stacks"
                : effectiveInput
                  ? `Folder ${basename(effectiveInput)}`
                  : "One folder, one sub-folder per condition"}
            </span>
          </div>
          {showSheet && (
            <div className={s.headActions}>
              <Button size="sm" variant="ghost" icon={<Plus size={14} strokeWidth={1.75} />} onClick={() => dispatch({ type: "addCondition" })}>
                Add condition
              </Button>
              <Button size="sm" variant="ghost" icon={<FolderInputIcon size={14} strokeWidth={1.75} />} onClick={() => setRefill(!refill)} aria-expanded={refill}>
                Fill from a folder
              </Button>
              <Button
                size="sm"
                icon={<Save size={14} strokeWidth={1.75} />}
                disabled={!counts.conditions}
                onClick={() => setSave(save.open ? { open: false } : { open: true, path: defaultSavePath(draft, roots.data?.roots[0] ?? null) ?? "", busy: false, done: null, error: null })}
                aria-expanded={save.open}
              >
                Save experiment…
              </Button>
            </div>
          )}
        </header>

        {save.open && (
          <form
            className={s.saveRow}
            onSubmit={(e) => {
              e.preventDefault();
              void doSave();
            }}
          >
            <label htmlFor="save-path" className={s.saveLabel}>
              Save as
            </label>
            <input id="save-path" className={s.savePath} value={save.path} onChange={(e) => setSave({ ...save, path: e.target.value, done: null, error: null })} spellCheck={false} />
            <Button type="submit" size="sm" variant="primary" loading={save.busy} disabled={!save.path.trim().toLowerCase().endsWith(".json")}>
              Save
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setSave({ open: false })}>
              Cancel
            </Button>
            <p className={s.saveMsg} role="status">
              {save.error ? (
                <span className={s.saveErr}>Not saved: {save.error}. Choose a .json path inside an allowed folder.</span>
              ) : save.done ? (
                `Saved. Reopen it from the library, or share the file with the stacks.`
              ) : !save.path.trim().toLowerCase().endsWith(".json") ? (
                "The file name must end in .json."
              ) : (
                "The stacks stay where they are; the file records which stacks, blanks and settings to use."
              )}
            </p>
          </form>
        )}

        <div className={s.body}>
          {tunedNotice}
          {refill && (
            <div className={s.inset}>
              <FolderPicker
                title={counts.conditions ? "Replace the conditions with a folder's sub-folders" : "Fill from a folder"}
                tall
                start={startFolder}
                mode={{
                  kind: "folder",
                  action: "Fill from",
                  onPick: (p) => {
                    setRefill(false);
                    void fill(p);
                  },
                }}
                onCancel={() => setRefill(false)}
              />
            </div>
          )}
          {startError && (
            <div className={s.inset}>
              <Notice tone="error" title="Nothing was filled">
                {startError}
              </Notice>
            </div>
          )}

          {kindChoice && (
            <div className={s.inset}>
              <Notice tone="info" title={`Which analysis is ${basename(kindChoice.path)} for?`}>
                Its settings do not say, and it would run as more than one. Choose the analysis to open it with.
                <span className={s.choiceRow} role="group" aria-label="Open as">
                  {kindChoice.choices.map((k) => (
                    <Button key={k} size="sm" onClick={() => apply(kindChoice.manifest, kindChoice.path, k)}>
                      {analyses.find((a) => a.id === k)?.title ?? k}
                    </Button>
                  ))}
                </span>
              </Notice>
            </div>
          )}

          {!manifestKind && analysis ? (
            <FolderInput
              folder={effectiveInput}
              onFolder={setInputDir}
              conditionParam={params.find((p) => p.name === "condition_from")}
              conditionFrom={String(settings.condition_from ?? "parent")}
              onConditionFrom={(v) => setSetting("condition_from", v)}
            />
          ) : loading ? (
            <div className={s.loading} aria-busy="true" aria-label={loading}>
              <p className={s.loadingText}>{loading}</p>
              {[0, 1, 2].map((i) => (
                <div key={i} className={s.ghost}>
                  <Skeleton width={160} height={16} />
                  <Skeleton width="70%" height={12} />
                  <Skeleton width="62%" height={12} />
                </div>
              ))}
            </div>
          ) : !showSheet ? (
            <StartPanel
              startFolder={startFolder}
              tunedOn={tunedOn}
              onFill={(p) => void fill(p)}
              onEmpty={() => {
                dispatch({ type: "addCondition" });
                setStarted(true);
              }}
            />
          ) : (
            <>
              {notes.length > 0 && (
                <div className={s.inset}>
                  <Notice tone="info">{notes.join(" ")}</Notice>
                </div>
              )}
              {ignoredExtras > 0 && analysis && (
                <div className={s.inset}>
                  <Notice tone="warn" title={`${analysis.title} has no extra fields`}>
                    {ignoredExtras === 1
                      ? "The stack marked extra counts as a sample here. Remove it if it should not count."
                      : `The ${ignoredExtras} stacks marked extra count as samples here. Remove them if they should not count.`}
                  </Notice>
                </div>
              )}
              {usesExtras(manifestKind) && counts.suggestions > 0 && (
                <div className={s.inset}>
                  <div className={s.suggestBanner}>
                    <div>
                      <strong>
                        {counts.suggestions === 1 ? "1 stack looks" : `${counts.suggestions} stacks look`} like an extra field
                      </strong>
                      <p>Extra fields are analysed and shown, but left out of the group statistics, so each sample counts once.</p>
                    </div>
                    <Button size="sm" onClick={() => dispatch({ type: "acceptSuggestions" })}>
                      Mark {counts.suggestions === 1 ? "it" : `all ${counts.suggestions}`} as extra
                    </Button>
                  </div>
                </div>
              )}
              {draft.conditions.map((c, i) => (
                <div key={c.id} id={`cond-${c.id}`}>
                  <ConditionBlock
                    condition={c}
                    index={i}
                    count={draft.conditions.length}
                    dispatch={dispatch}
                    problems={mapped.filter((p) => p.conditionIds.includes(c.id))}
                    usesBlanks={blanksUsed}
                    usesExtras={usesExtras(manifestKind)}
                    startFolder={startFolder}
                  />
                </div>
              ))}
              <div className={s.addCondition}>
                <Button variant="ghost" icon={<Plus size={14} strokeWidth={1.75} />} onClick={() => dispatch({ type: "addCondition" })}>
                  Add condition
                </Button>
              </div>
            </>
          )}
        </div>
      </section>

      <aside className={s.side} aria-label="Analysis and run">
        {catalog.isError ? (
          <div className={s.inset}>
            <Notice tone="error" title="The analyses could not be loaded">
              {catalog.error.message}. Check that FluoroStats is still running, then reload the page.
            </Notice>
          </div>
        ) : catalog.isPending ? (
          <div className={s.loading}>
            {[0, 1, 2, 3, 4].map((i) => (
              <Skeleton key={i} width="80%" height={14} />
            ))}
          </div>
        ) : (
          <RunPanel
            analyses={analyses}
            analysis={analysis}
            onAnalysis={(id) => {
              setAnalysisId(id);
              setSubmitError([]);
            }}
            params={manifestKind ? params : params.filter((p) => p.name !== "condition_from")}
            settings={settings}
            onSetting={setSetting}
            channels={meta.data?.channels ?? []}
            outputBase={outputBase}
            onOutputBase={setOutputBase}
            outputPreview={outputPreview}
            startFolder={startFolder}
            readiness={summary}
            checking={checking}
            checklist={checklist}
            blocked={blocked}
            submitting={submitting}
            submitError={submitError}
            runLabel={runLabel}
            onRun={() => void run()}
            onJump={jump}
          />
        )}
      </aside>
    </div>
  );
}
