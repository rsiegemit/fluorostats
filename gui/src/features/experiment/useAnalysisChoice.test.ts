import { renderHook } from "@testing-library/react";
import type { Analysis } from "@/api/types";
import { useApp } from "@/app/store";
import { useAnalysisChoice } from "./useAnalysisChoice";
import type { ExperimentSetup } from "./useExperimentSetup";
import type { Draft } from "./draft";

// Explore's rule (`useDefaultAnalysis`), the one rule for the stack open in Explore and for the experiment's first stack
const { rule } = vi.hoisted(() => ({ rule: vi.fn() }));
vi.mock("./useDefaultAnalysis", () => ({ useDefaultAnalysis: rule }));

const analysis = (id: string, planes: "2d" | "3d", over: Partial<Analysis> = {}): Analysis => ({ id, title: id, planes, general: true, params: [], ...over }) as unknown as Analysis;
const FOR_3D = analysis("for-3d", "3d");
const FOR_2D = analysis("for-2d", "2d");
const DEPTH = analysis("depth-like", "3d", { general: false, fits_windows: true });
const LIVE_DEAD = analysis("live-dead-like", "3d", { general: false, found_classes: ["live", "dead"] } as Partial<Analysis>);
const CATALOG = [FOR_3D, FOR_2D, DEPTH, LIVE_DEAD];

const draftOf = (paths: string[]): Draft => ({
  folder: "/d",
  control: null,
  conditions: [{ id: "c1", name: "Dose 0", color: 0, blanks: [], stacks: paths.map((path, i) => ({ id: `s${i}`, path, label: null, role: "primary", suggestion: null })) }],
});

const setupOf = (draft: Draft, setAnalysisId = vi.fn()): ExperimentSetup =>
  ({ draft, analysisId: null, setAnalysisId, tunedOn: null, overrides: {}, setOverrides: vi.fn() }) as unknown as ExperimentSetup;

/** What the full rule finds for a stack: one plane for "img" files, a live and a dead dye for "live" files, a blank-named
    stack in its folder ("with-blank", or any stack open in Explore's dataset), else the general analysis. */
const ruled = (path: string | null) => (!path ? FOR_3D : path.includes("img") ? FOR_2D : path.includes("live") ? LIVE_DEAD : path.includes("with-blank") || path.startsWith("/e/") ? DEPTH : FOR_3D);

beforeEach(() => {
  window.localStorage.clear();
  useApp.setState({ stackPath: null, pendingRun: null });
  rule.mockImplementation((_: readonly Analysis[], path: string | null) => ({ analysis: ruled(path), settled: true }));
});

describe("the analysis Experiment opens on with no stack open in Explore (r13 hc N3)", () => {
  it("shows the general default before a fill but keeps none, then opens a folder of 2D images on the 2D analysis", () => {
    const setAnalysisId = vi.fn();
    const { result, rerender } = renderHook(({ setup }) => useAnalysisChoice(CATALOG, setup), { initialProps: { setup: setupOf(draftOf([]), setAnalysisId) } });
    expect(result.current.kind).toBe("for-3d");
    expect(setAnalysisId).not.toHaveBeenCalled();
    rerender({ setup: setupOf(draftOf(["/d/img_1.tif", "/d/img_2.tif"]), setAnalysisId) });
    expect(rule).toHaveBeenLastCalledWith(CATALOG, "/d/img_1.tif");
    expect(result.current.kind).toBe("for-2d");
    const keep = setAnalysisId.mock.calls[0]![0] as (current: string | null) => string;
    expect(keep(null)).toBe("for-2d");
  });

  it("decides a filled folder by Explore's full rule on its first stack: planes, channel names, and no-dye stacks beside it", () => {
    const { result } = renderHook(() => useAnalysisChoice(CATALOG, setupOf(draftOf(["/d/c1.tif"]))));
    expect(result.current.kind).toBe("for-3d");
  });

  // r31 real-data G1: a folder with one blank file opened on Dye penetration in Explore, on the 3D network in Experiment
  it("opens a filled folder with a blank-named stack beside its first stack on the analysis Explore opens it on", () => {
    const setAnalysisId = vi.fn();
    const { result } = renderHook(() => useAnalysisChoice(CATALOG, setupOf(draftOf(["/d/with-blank/c1.tif"]), setAnalysisId)));
    expect(rule).toHaveBeenLastCalledWith(CATALOG, "/d/with-blank/c1.tif");
    expect(result.current.kind).toBe("depth-like");
    const keep = setAnalysisId.mock.calls[0]![0] as (current: string | null) => string;
    expect(keep(null)).toBe("depth-like");
  });

  // r33 real-data F1: the general analysis (and the blanks it leaves out) showed for ~2.5 s before the first stack decided
  it("shows no analysis while the first stack of a filled folder is still being read, then the one its rule finds", () => {
    const setAnalysisId = vi.fn();
    rule.mockImplementation((_: readonly Analysis[], path: string | null) => ({ analysis: path ? undefined : FOR_3D, settled: !path }));
    const { result, rerender } = renderHook(({ setup }) => useAnalysisChoice(CATALOG, setup), { initialProps: { setup: setupOf(draftOf(["/d/with-blank/c1.tif"]), setAnalysisId) } });
    expect(result.current.analysis).toBeUndefined();
    expect(result.current.loading).toBe("Reading d…");
    expect(setAnalysisId).not.toHaveBeenCalled();
    rule.mockImplementation((_: readonly Analysis[], path: string | null) => ({ analysis: ruled(path), settled: true }));
    rerender({ setup: setupOf(draftOf(["/d/with-blank/c1.tif"]), setAnalysisId) });
    expect(result.current.loading).toBeNull();
    expect(result.current.kind).toBe("depth-like");
  });

  // r16 app F2: a folder of a live and a dead dye opened on the general analysis
  it("opens a filled folder whose first stack names a live and a dead dye on Live/Dead", () => {
    const setAnalysisId = vi.fn();
    const { result } = renderHook(() => useAnalysisChoice(CATALOG, setupOf(draftOf(["/d/live_1.tif", "/d/live_2.tif"]), setAnalysisId)));
    expect(result.current.kind).toBe("live-dead-like");
    const keep = setAnalysisId.mock.calls[0]![0] as (current: string | null) => string;
    expect(keep(null)).toBe("live-dead-like");
  });

  // release regression (r9 H1): on its first render the experiment took the analysis of another dataset's stack open in Explore, before "Start from …" was answered
  it("never takes the analysis of a stack open in Explore from another dataset than the experiment's, the question answered or not", () => {
    useApp.setState({ stackPath: "/e/open.tif" });
    const setAnalysisId = vi.fn();
    const { result } = renderHook(() => useAnalysisChoice(CATALOG, { ...setupOf(draftOf(["/d/c1.tif"]), setAnalysisId), elsewhere: true }));
    expect(rule).toHaveBeenCalledWith(CATALOG, null);
    // the open stack is not read at all, and the experiment's own first stack decides, a blank beside it counted (G1)
    expect(rule).not.toHaveBeenCalledWith(CATALOG, "/e/open.tif");
    expect(rule).toHaveBeenLastCalledWith(CATALOG, "/d/c1.tif");
    expect(result.current.kind).toBe("for-3d");
    const keep = setAnalysisId.mock.calls[0]![0] as (current: string | null) => string;
    expect(keep(null)).toBe("for-3d");
  });

  it("opens an experiment from elsewhere on its own first stack's blank-beside analysis, never on the open stack's", () => {
    useApp.setState({ stackPath: "/e/open.tif" });
    const { result } = renderHook(() => useAnalysisChoice(CATALOG, { ...setupOf(draftOf(["/d/with-blank/c1.tif"])), elsewhere: true }));
    expect(rule).not.toHaveBeenCalledWith(CATALOG, "/e/open.tif");
    expect(result.current.kind).toBe("depth-like");
  });

  it("reads the stack open in Explore by the full rule, the experiment's own stacks not at all", () => {
    useApp.setState({ stackPath: "/e/open.tif" });
    const { result } = renderHook(() => useAnalysisChoice(CATALOG, setupOf(draftOf(["/d/img_1.tif"]))));
    expect(rule).toHaveBeenCalledWith(CATALOG, "/e/open.tif");
    expect(rule).toHaveBeenLastCalledWith(CATALOG, null);
    expect(result.current.kind).toBe("depth-like");
  });
});
