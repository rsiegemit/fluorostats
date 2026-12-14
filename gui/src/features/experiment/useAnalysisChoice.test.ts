import { renderHook } from "@testing-library/react";
import type { Analysis } from "@/api/types";
import { useApp } from "@/app/store";
import { useAnalysisChoice } from "./useAnalysisChoice";
import type { ExperimentSetup } from "./useExperimentSetup";
import type { Draft } from "./draft";

// Explore's rule, read from the stack at hand, and each filled stack's header (its planes)
const { rule, meta } = vi.hoisted(() => ({ rule: vi.fn(), meta: vi.fn() }));
vi.mock("./useDefaultAnalysis", () => ({ useDefaultAnalysis: rule }));
vi.mock("@/api/hooks", () => ({ useMeta: meta }));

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

/** A stack's header: one plane for "img" files, 12 for the rest; the channels a "live" file names as a microscope does. */
const planesOf = (path: string | null) =>
  path
    ? { data: { shape: [1, path.includes("img") ? 1 : 12, 64, 64], channels: path.includes("live") ? [{ name: "SYTO 9" }, { name: "PI" }] : [{ name: "Ch1" }] }, isError: false }
    : { data: undefined, isError: false };

beforeEach(() => {
  window.localStorage.clear();
  useApp.setState({ stackPath: null, pendingRun: null });
  // the full rule on the open stack picks the depth analysis (blanks beside it); with none, the general one
  rule.mockImplementation((_: readonly Analysis[], path: string | null) => ({ analysis: path ? DEPTH : FOR_3D, settled: true }));
  meta.mockImplementation(planesOf);
});

describe("the analysis Experiment opens on with no stack open in Explore (r13 hc N3)", () => {
  it("shows the general default before a fill but keeps none, then opens a folder of 2D images on the 2D analysis", () => {
    const setAnalysisId = vi.fn();
    const { result, rerender } = renderHook(({ setup }) => useAnalysisChoice(CATALOG, setup), { initialProps: { setup: setupOf(draftOf([]), setAnalysisId) } });
    expect(result.current.kind).toBe("for-3d");
    expect(setAnalysisId).not.toHaveBeenCalled();
    rerender({ setup: setupOf(draftOf(["/d/img_1.tif", "/d/img_2.tif"]), setAnalysisId) });
    expect(meta).toHaveBeenLastCalledWith("/d/img_1.tif");
    expect(result.current.kind).toBe("for-2d");
    const keep = setAnalysisId.mock.calls[0]![0] as (current: string | null) => string;
    expect(keep(null)).toBe("for-2d");
  });

  it("decides a filled folder by its planes and its first stack's channel names, never by blanks a stack open in Explore would", () => {
    const { result } = renderHook(() => useAnalysisChoice(CATALOG, setupOf(draftOf(["/d/c1.tif"]))));
    expect(result.current.kind).toBe("for-3d");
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
    expect(rule).toHaveBeenLastCalledWith(CATALOG, null);
    expect(result.current.kind).toBe("for-3d");
    const keep = setAnalysisId.mock.calls[0]![0] as (current: string | null) => string;
    expect(keep(null)).toBe("for-3d");
  });

  it("reads the stack open in Explore by the full rule, the experiment's own stacks not at all", () => {
    useApp.setState({ stackPath: "/e/open.tif" });
    const { result } = renderHook(() => useAnalysisChoice(CATALOG, setupOf(draftOf(["/d/img_1.tif"]))));
    expect(rule).toHaveBeenLastCalledWith(CATALOG, "/e/open.tif");
    expect(meta).toHaveBeenLastCalledWith(null);
    expect(result.current.kind).toBe("depth-like");
  });
});
