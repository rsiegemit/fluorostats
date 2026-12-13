import { renderHook } from "@testing-library/react";
import type { Analysis } from "@/api/types";
import { useApp } from "@/app/store";
import type { Draft } from "./model";
import { useAnalysisChoice } from "./useAnalysisChoice";
import type { ExperimentSetup } from "./useExperimentSetup";

// Explore's rule, read from the stack at hand: a single 2D image opens on the analysis of single planes; no stack on the general one
const { rule } = vi.hoisted(() => ({ rule: vi.fn() }));
vi.mock("@/lib/useDefaultAnalysis", () => ({ useDefaultAnalysis: rule }));

const analysis = (id: string, planes: "2d" | "3d"): Analysis => ({ id, title: id, planes, params: [] }) as unknown as Analysis;
const FOR_3D = analysis("for-3d", "3d");
const FOR_2D = analysis("for-2d", "2d");

const draftOf = (paths: string[]): Draft => ({
  folder: "/d",
  control: null,
  conditions: [{ id: "c1", name: "Dose 0", color: 0, blanks: [], stacks: paths.map((path, i) => ({ id: `s${i}`, path, label: null, role: "primary", suggestion: null })) }],
});

const setupOf = (draft: Draft, setAnalysisId = vi.fn()): ExperimentSetup =>
  ({ draft, analysisId: null, setAnalysisId, tunedOn: null, overrides: {}, setOverrides: vi.fn() }) as unknown as ExperimentSetup;

beforeEach(() => {
  useApp.setState({ stackPath: null, pendingRun: null });
  rule.mockImplementation((_: readonly Analysis[], path: string | null) => ({ analysis: path ? FOR_2D : FOR_3D, settled: true }));
});

describe("the analysis Experiment opens on with no stack open in Explore (r13 hc N3)", () => {
  it("shows the general default before a fill but keeps none, so the filled stacks decide", () => {
    const setAnalysisId = vi.fn();
    const { result, rerender } = renderHook(({ setup }) => useAnalysisChoice([FOR_3D, FOR_2D], setup), { initialProps: { setup: setupOf(draftOf([]), setAnalysisId) } });
    expect(result.current.kind).toBe("for-3d");
    expect(setAnalysisId).not.toHaveBeenCalled();
    // filled with single 2D images: the first of them is the stack at hand
    rerender({ setup: setupOf(draftOf(["/d/img_1.tif", "/d/img_2.tif"]), setAnalysisId) });
    expect(rule).toHaveBeenLastCalledWith([FOR_3D, FOR_2D], "/d/img_1.tif");
    expect(result.current.kind).toBe("for-2d");
    expect(setAnalysisId).toHaveBeenCalledTimes(1);
    const keep = setAnalysisId.mock.calls[0]![0] as (current: string | null) => string;
    expect(keep(null)).toBe("for-2d");
  });

  it("reads the stack open in Explore before the experiment's own", () => {
    useApp.setState({ stackPath: "/e/open.tif" });
    renderHook(() => useAnalysisChoice([FOR_3D, FOR_2D], setupOf(draftOf(["/d/img_1.tif"]))));
    expect(rule).toHaveBeenLastCalledWith([FOR_3D, FOR_2D], "/e/open.tif");
  });
});
