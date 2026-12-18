import { useCallback, useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useNavigate, useSearchParams } from "react-router-dom";
import { RUN_RECORD } from "@/lib/analyses";
import { api } from "@/api/client";
import { keys } from "@/api/hooks";
import type { Analysis, Manifest } from "@/api/types";
import { useApp } from "@/app/store";
import { basename, dirname } from "@/lib/format";
import { DATASET_LAYOUT } from "@/lib/copy";
import { levelOf, type NestMode, nothingFound } from "./fill";
import { usePooledQuestion } from "./Pooled";

/** A sentence as the middle of another: its first letter lowered, a format's capitals ("TIFF") kept. */
const lowerFirst = (t: string) => t.charAt(0).toLowerCase() + t.slice(1);
import { dataFolder } from "./naming";
import { fillFromFolder } from "./fillFromFolder";
import { loadManifest, type ManifestKind, resolveKind } from "./manifest";
import { exploreTune, tuneKey, type ExperimentSetup } from "./useExperimentSetup";
import type { Draft } from "./draft";

/** How the last fill read folders that hold their stacks in sub-folders, or a sample sheet, so the sheet can offer the other ways:
    the folder names at each level (`levels`) and a sample sheet that names the conditions (`sheet`). */
export interface Nesting {
  folder: string;
  mode: NestMode;
  levels?: string[][];
  sheet?: string;
  /** The folder holds sub-folders of stacks (`Filled.folders`): without them no folder can name a condition. */
  folders?: boolean;
}

const NO_TAKERS: readonly string[] = [];

/** The sizes a person gives for a dataset's files that record none: of that dataset only. */
const GIVEN_SIZES = ["pixel_size_um", "z_step_um"];

/** Fill the experiment from a data folder: one condition per sub-folder (`mode`: how stacks in sub-folders of those are read),
    blanks taken by name only when the analysis `usesBlanks`. Choosing an analysis that does the other before the filled
    conditions are changed fills them again, so blanks come and go with the analysis; so do pictures (PNG, JPEG), taken
    as stacks by an analysis of single-plane pictures (`images`). A folder of single pictures and no z-stack opens the
    general analysis of 2D images (`twoD`), which measures them, and says so. `blankTakers`: the analyses that take blanks, named
    where a fill leaves out a blank for want of one. */
/** The folder the experiment was last filled from, how, and the draft that fill made. */
type LastFill = { folder: string; mode: NestMode; usesBlanks: boolean; images: boolean; draft: Draft };
let lastFill: LastFill | null = null;

export function useFillFromFolder(
  { draft, titleEdit, dispatch, setExtras, setNotes, setInputDir, setStarted, setLoading, setStartError, setTitleEdit, setAnalysisId, setOverrides }: ExperimentSetup,
  usesBlanks: boolean,
  images = false,
  twoD?: Analysis,
  blankTakers: readonly string[] = NO_TAKERS,
) {
  const setFolderPath = useApp((st) => st.setFolderPath);
  const [nesting, setNesting] = useState<Nesting | null>(null);
  // kept beyond this view: leaving Experiment (to change the analysis in Explore) and coming back still fills the folder
  // again for the analysis now chosen, its blanks taken as a fresh fill takes them
  const [last, setLastHere] = useState<LastFill | null>(() => lastFill);
  const setLast = (to: LastFill) => {
    lastFill = to;
    setLastHere(to);
  };
  // the experiment's folder and run name before a fill, read when it lands (never a reason to make a new `fill`)
  const before = useRef({ draft, titleEdit });
  before.current = { draft, titleEdit };
  const fill = useCallback(
    async (folder: string, mode: NestMode = "auto") => {
      const named = before.current.titleEdit;
      setLoading(`Reading ${basename(folder)}…`);
      setStartError(null);
      try {
        const out = await fillFromFolder(folder, mode, usesBlanks, images, blankTakers);
        const pictures = !!out.pictures && !!twoD;
        if (pictures) setAnalysisId(twoD.id);
        setLast({ folder, mode, usesBlanks, images: images || pictures, draft: out.draft });
        // a run name typed for another dataset's stacks never carries into these: they get their own (r13 walk-3 L-c)
        const was = dataFolder(before.current.draft);
        if (was !== null && was !== dataFolder(out.draft)) {
          // a name typed while the folder was read is the user's for these stacks: never dropped
          if (before.current.titleEdit === named) setTitleEdit(null);
          // nor a pixel size or z-step typed for the other dataset's files: these are asked about for themselves (r38 newlab NL-W)
          setOverrides((all) => Object.fromEntries(Object.entries(all).map(([kind, values]) => [kind, Object.fromEntries(Object.entries(values ?? {}).filter(([name]) => !GIVEN_SIZES.includes(name)))])));
        }
        dispatch({ type: "load", draft: out.draft });
        // a double-click that opened the folder must not leave the new rows selected
        window.getSelection()?.removeAllRanges();
        setExtras({});
        setNotes(pictures ? [`${basename(folder)} holds single pictures, no z-stack: they are measured with ${twoD.title}.`, ...out.notes] : out.notes);
        setNesting(
          out.nested || out.sheet
            ? { folder, mode: out.nested ?? "split", folders: out.folders ?? true, ...(out.levels ? { levels: out.levels } : {}), ...(out.sheet ? { sheet: out.sheet } : {}) }
            : null,
        );
        setInputDir(folder);
        setFolderPath(folder);
        setStarted(true);
        if (!out.draft.conditions.length) setStartError(`${basename(folder)}: ${lowerFirst(nothingFound(out))}. ${out.picturesOnly ? "Choose an analysis of 2D images, or a folder of stacks" : `Choose the folder that holds ${DATASET_LAYOUT}`}.`);
      } catch (e) {
        setStartError(`Could not read ${basename(folder)}: ${e instanceof Error ? e.message : String(e)}`);
      } finally {
        setLoading(null);
      }
    },
    [setFolderPath, dispatch, setExtras, setNotes, setInputDir, setStarted, setLoading, setStartError, setTitleEdit, setAnalysisId, setOverrides, usesBlanks, images, twoD, blankTakers],
  );
  // the conditions were filled for an analysis that does the other with blanks (or pictures), and are unchanged since:
  // filled again, and `updating` until then, so Run waits for them
  const stale = !!last && (last.usesBlanks !== usesBlanks || last.images !== images) && last.draft === draft;
  useEffect(() => {
    if (stale && last) void fill(last.folder, last.mode);
  }, [stale, last, fill]);
  // a folder level the user named for the conditions that pools same-named folders of different parents is asked about
  const pooledQuestion = usePooledQuestion(draft, (d) => dispatch({ type: "load", draft: d }), levelOf(last?.mode ?? "auto") !== null);
  return { fill, nesting, updating: stale, pooledQuestion };
}

/** Open a saved experiment (`open`); one that would run as several analyses waits for a pick, which `apply` takes. */
export function useOpenManifest(setup: ExperimentSetup) {
  const { dispatch, setAnalysisId, setOverrides, setExtras, setTitleEdit, setNotes, setKindChoice, setStarted, setLoading, setStartError, setTunedOn, setTuned, setTuneSeen } = setup;

  const queryClient = useQueryClient();
  const apply = useCallback(
    (manifest: Manifest, path: string, kind: ManifestKind) => {
      const loaded = loadManifest(manifest, dirname(path), kind, queryClient.getQueryData<Analysis[]>(keys.analyses)?.find((a) => a.id === kind));
      dispatch({ type: "load", draft: loaded.draft });
      setAnalysisId(loaded.kind);
      setOverrides((o) => ({ ...o, [loaded.kind]: loaded.settings }));
      // a saved experiment's settings are its own: Explore's current tune is passed over, a newer one is taken
      setTunedOn(null);
      setTuned(null);
      setTuneSeen(tuneKey(exploreTune(useApp.getState().stackPath)));
      setExtras(loaded.extras);
      setTitleEdit(loaded.title);
      setNotes([]);
      setKindChoice(null);
      setStarted(true);
    },
    [queryClient, dispatch, setAnalysisId, setOverrides, setExtras, setTitleEdit, setNotes, setKindChoice, setStarted, setTunedOn, setTuned, setTuneSeen],
  );

  const navigate = useNavigate();
  const open = useCallback(
    async (path: string) => {
      // a run's record is a finished run, never an experiment to set up: its results open
      if (basename(path) === RUN_RECORD) {
        navigate(`/results?path=${encodeURIComponent(dirname(path))}`, { replace: true });
        return;
      }
      setLoading(`Opening ${basename(path)}…`);
      setStartError(null);
      setKindChoice(null);
      try {
        const { manifest } = await api.loadManifest(path);
        const analyses = await queryClient.ensureQueryData({ queryKey: keys.analyses, queryFn: api.analyses });
        const found = await resolveKind(manifest, analyses, api.validateManifest);
        if ("kind" in found) apply(manifest, path, found.kind);
        else setKindChoice({ path, manifest, choices: found.choices });
      } catch (e) {
        setStartError(`Could not open ${basename(path)}: ${e instanceof Error ? e.message : String(e)}`);
      } finally {
        setLoading(null);
      }
    },
    [apply, queryClient, setLoading, setStartError, setKindChoice, navigate],
  );

  return { apply, open };
}

/** ?folder= fills from that folder; ?manifest= opens a saved experiment. */
export function useUrlSource(fill: (folder: string) => Promise<void>, open: (path: string) => Promise<void>) {
  const [search] = useSearchParams();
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
}
