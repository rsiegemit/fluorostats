import type { ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { StackLayout } from "@/api/client";
import type { StackHeader } from "@/api/types";
import type { Draft } from "./draft";

let headers = new Map<string, StackHeader>();
vi.mock("./headers", () => ({ useHeaders: () => headers }));
const meta = vi.fn();
// the engine's fit as it answers for these stacks (`fit_defaults.fitted`, tests/test_fit_defaults.py): windows past a
// 100 µm stack become 0–50, 0–100 and full; each stack's reference ends 10 µm down
const FIT_100 = [[0, 50], [0, 100], "full"];
const fit = vi.fn((values: Record<string, unknown>, stacks: readonly StackLayout[], given: readonly string[]) => {
  const shallowest = Math.min(...stacks.map((s) => (s.shape[1] - 1) * s.voxel_size_um[0]));
  const windows = given.includes("auc_windows_um") || shallowest >= 200 ? values.auc_windows_um : FIT_100;
  return Promise.resolve({ values: { ...values, auc_windows_um: windows }, reference_um: stacks.map(() => 10) });
});
vi.mock("@/api/client", () => ({ api: { meta: (p: string) => meta(p), fit: (v: Record<string, unknown>, s: readonly StackLayout[], g: readonly string[]) => fit(v, s, g) } }));
const { useDepthWindows, withoutCarriedWindows } = await import("./useDepthWindows");

const read = (path: string, z: number, dz: number): StackHeader => ({ path, state: "read", reason: "", imaging: { shape: [1, z, 64, 64], voxel_um: [dz, 1, 1], calibrated: true, channels: [], constant: null } });
const stack = (path: string) => ({ id: path, path, label: null, role: "primary" as const, suggestion: null });
const draft: Draft = { folder: "/d", control: null, conditions: [{ id: "a", name: "A", color: 0, blanks: [], stacks: [stack("/d/a1.tif"), stack("/d/a2.tif")] }] };
const wrap = ({ children }: { children: ReactNode }) => <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>;
// the app's one retry of a failed query, without its wait; one client for the hook's renders
const retrying = () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: 1, retryDelay: 0 } } });
  return ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
};
const settings = { auc_windows_um: [[0, 100], [0, 200], "full"], n_surface: 10 };

describe("a depth experiment's windows", () => {
  it("are fitted by the engine to the stacks from their headers alone, the run's own settings sent, and say how deep for the run's record", async () => {
    headers = new Map([["/d/a1.tif", read("/d/a1.tif", 41, 5)], ["/d/a2.tif", read("/d/a2.tif", 11, 10)]]);
    const { result } = renderHook(() => useDepthWindows(settings, draft, true, undefined), { wrapper: wrap });
    // Run waits for the engine's answer
    expect(result.current.pending).toBe(true);
    await waitFor(() => expect(result.current.pending).toBe(false));
    expect(fit).toHaveBeenLastCalledWith(settings, [{ shape: [1, 41, 64, 64], voxel_size_um: [5, 1, 1] }, { shape: [1, 11, 64, 64], voxel_size_um: [10, 1, 1] }], []);
    expect(result.current.fittedTo).toBe(100);
    expect(result.current.settings.auc_windows_um).toEqual(FIT_100);
    expect(result.current.reference).toEqual([10, 10]);
    expect(meta).not.toHaveBeenCalled();
    // windows the user set stay as set: nothing was fitted
    const set = renderHook(() => useDepthWindows(settings, draft, true, { auc_windows_um: settings.auc_windows_um, channel: undefined }), { wrapper: wrap });
    await waitFor(() => expect(set.result.current.pending).toBe(false));
    expect(fit).toHaveBeenLastCalledWith(settings, expect.anything(), ["auc_windows_um"]);
    expect(set.result.current.fittedTo).toBeNull();
  });

  it("offer to leave out the stacks a window set by hand reaches past, the deepest window's first", async () => {
    headers = new Map([["/d/a1.tif", read("/d/a1.tif", 41, 5)], ["/d/a2.tif", read("/d/a2.tif", 11, 10)]]);
    const { result } = renderHook(() => useDepthWindows(settings, draft, true, settings), { wrapper: wrap });
    await waitFor(() => expect(result.current.pending).toBe(false));
    // a2 reaches 100 µm: past the 0–200 µm window only
    expect(result.current.shallow).toEqual([{ window: "0–200", ids: ["/d/a2.tif"], text: result.current.deep[0] }]);
    // fitted windows reach no stack: nothing to leave out
    const fitted = renderHook(() => useDepthWindows(settings, draft, true, undefined), { wrapper: wrap });
    await waitFor(() => expect(fitted.result.current.pending).toBe(false));
    expect(fitted.result.current.shallow).toEqual([]);
  });

  // r40 synthetic F2b: stacks with no z-step were fitted at 1 µm per slice (0–5 µm) whatever z-step the run was given
  it("are fitted at the z-step given for the run on stacks that record none, and only on those", async () => {
    const bare = (path: string, z: number): StackHeader => ({ ...read(path, z, 1), imaging: { ...read(path, z, 1).imaging!, calibrated: false, missing_axes: ["z"] } });
    headers = new Map([["/d/a1.tif", bare("/d/a1.tif", 11)], ["/d/a2.tif", read("/d/a2.tif", 11, 10)]]);
    const { result } = renderHook(() => useDepthWindows({ ...settings, z_step_um: "2.5" }, draft, true, undefined), { wrapper: wrap });
    await waitFor(() => expect(result.current.pending).toBe(false));
    expect(fit).toHaveBeenLastCalledWith(expect.anything(), [{ shape: [1, 11, 64, 64], voxel_size_um: [2.5, 1, 1] }, { shape: [1, 11, 64, 64], voxel_size_um: [10, 1, 1] }], []);
    expect(result.current.fittedTo).toBe(25);
    // the folder reopened: no z-step in its settings, the answer remembered for the file is the one the run takes
    localStorage.setItem("fluorostats.imagingAnswers", JSON.stringify({ "/d": { sizeFiles: "/d/a1.tif", size: { z_step_um: "5" } } }));
    const reopened = renderHook(() => useDepthWindows(settings, draft, true, undefined), { wrapper: wrap });
    await waitFor(() => expect(reopened.result.current.pending).toBe(false));
    expect(fit).toHaveBeenLastCalledWith(expect.anything(), [{ shape: [1, 11, 64, 64], voxel_size_um: [5, 1, 1] }, { shape: [1, 11, 64, 64], voxel_size_um: [10, 1, 1] }], []);
    localStorage.clear();
  });

  it("record no fit when the engine changed nothing", async () => {
    headers = new Map([["/d/a1.tif", read("/d/a1.tif", 41, 12)], ["/d/a2.tif", read("/d/a2.tif", 21, 24)]]);
    const { result } = renderHook(() => useDepthWindows(settings, draft, true, undefined), { wrapper: wrap });
    await waitFor(() => expect(result.current.pending).toBe(false));
    expect(result.current.settings).toBe(settings);
    expect(result.current.fittedTo).toBeNull();
  });

  it("wait while a stack's depth is unknown, and leave a stack that cannot be read out", async () => {
    headers = new Map([["/d/a1.tif", read("/d/a1.tif", 41, 5)]]);
    const { result, rerender } = renderHook(() => useDepthWindows(settings, draft, true, undefined), { wrapper: wrap });
    expect(result.current.pending).toBe(true);
    expect(result.current.fittedTo).toBeNull();
    headers = new Map([...headers, ["/d/a2.tif", { path: "/d/a2.tif", state: "unreadable", reason: "the file is empty", imaging: null } as StackHeader]]);
    rerender();
    await waitFor(() => expect(result.current.pending).toBe(false));
    // a1 alone: 200 µm deep, so the 0-200 µm window fits and nothing changes
    expect(result.current.fittedTo).toBeNull();
    expect(result.current.settings).toBe(settings);
  });

  it("ask nothing of another analysis, or with no stack read", () => {
    const other = renderHook(() => useDepthWindows(settings, draft, false, undefined), { wrapper: wrap });
    expect(other.result.current).toMatchObject({ settings, pending: false, reference: [] });
    headers = new Map([["/d/a1.tif", { path: "/d/a1.tif", state: "unreadable", reason: "", imaging: null } as StackHeader], ["/d/a2.tif", { path: "/d/a2.tif", state: "unreadable", reason: "", imaging: null } as StackHeader]]);
    const none = renderHook(() => useDepthWindows(settings, draft, true, undefined), { wrapper: wrap });
    expect(none.result.current).toMatchObject({ settings, pending: false, fittedTo: null });
  });

  // r37 app-real N1: a fit that failed let Run go ahead on the catalog's 0–100 and 0–200 µm windows, with no message
  it("ask a failed fit again, and wait meanwhile rather than run on the catalog's windows", async () => {
    headers = new Map([["/d/a1.tif", read("/d/a1.tif", 41, 5)], ["/d/a2.tif", read("/d/a2.tif", 11, 10)]]);
    fit.mockClear();
    fit.mockRejectedValueOnce(new Error("503 Service Unavailable"));
    const { result } = renderHook(() => useDepthWindows(settings, draft, true, undefined), { wrapper: retrying() });
    expect(result.current.pending).toBe(true);
    await waitFor(() => expect(result.current.pending).toBe(false));
    expect(fit).toHaveBeenCalledTimes(2);
    expect(result.current.fitError).toBeNull();
    expect(result.current.settings.auc_windows_um).toEqual(FIT_100);
  });

  // r38 app-real N1: a 200 that gave the catalog's windows back, though stacks are shallower, let Run go ahead unfitted
  it("hold Run when the engine answers without fitting windows that reach past a stack, until it is fitted again", async () => {
    headers = new Map([["/d/a1.tif", read("/d/a1.tif", 41, 5)], ["/d/a2.tif", read("/d/a2.tif", 11, 10)]]);
    fit.mockClear();
    fit.mockImplementationOnce((values) => Promise.resolve({ values: { ...values, auc_windows_um: values.auc_windows_um }, reference_um: [10, 10] }));
    const { result } = renderHook(() => useDepthWindows(settings, draft, true, undefined), { wrapper: wrap });
    await waitFor(() => expect(result.current.fitError).not.toBeNull());
    expect(result.current.fitError).toMatch(/could not be fitted to the stacks \(the engine answered without fitting them\).*Fit again to run\.$/);
    expect(result.current.settings).toBe(settings);
    act(() => result.current.refit());
    await waitFor(() => expect(result.current.fitError).toBeNull());
    expect(result.current.settings.auc_windows_um).toEqual(FIT_100);
    // windows the user set are kept as set: the same answer is no failure
    fit.mockImplementationOnce((values) => Promise.resolve({ values: { ...values, auc_windows_um: values.auc_windows_um }, reference_um: [10, 10] }));
    const set = renderHook(() => useDepthWindows(settings, draft, true, { auc_windows_um: settings.auc_windows_um }), { wrapper: wrap });
    await waitFor(() => expect(set.result.current.pending).toBe(false));
    expect(set.result.current.fitError).toBeNull();
  });

  it("hold Run with the reason when the fit fails even asked again, until it is fitted again", async () => {
    headers = new Map([["/d/a1.tif", read("/d/a1.tif", 41, 5)], ["/d/a2.tif", read("/d/a2.tif", 11, 10)]]);
    fit.mockClear();
    fit.mockRejectedValueOnce(new Error("Could not connect to the server")).mockRejectedValueOnce(new Error("Could not connect to the server"));
    const { result } = renderHook(() => useDepthWindows(settings, draft, true, undefined), { wrapper: retrying() });
    await waitFor(() => expect(result.current.fitError).not.toBeNull());
    expect(fit).toHaveBeenCalledTimes(2);
    expect(result.current.fitError).toMatch(/could not be fitted to the stacks \(Could not connect to the server\).*Fit again to run\.$/);
    // the catalog's windows stay unfitted, which is what the hold is about: Run does not take them
    expect(result.current.pending).toBe(false);
    expect(result.current.settings).toBe(settings);
    act(() => result.current.refit());
    await waitFor(() => expect(result.current.fitError).toBeNull());
    expect(result.current.settings.auc_windows_um).toEqual(FIT_100);
    expect(result.current.pending).toBe(false);
  });
});

// r39 app-real N1: Explore's windows reached the experiment as the user's, so an unfitted Explore (its fit failed, or answered
// without changing them) left the catalog's windows "set" and Run enabled on stacks they do not suit
describe("the windows Explore carried to the experiment", () => {
  const catalog = settings.auc_windows_um;
  const tuned = { auc_windows_um: catalog, n_surface: 10 };
  const carried = (overrides: Record<string, unknown> | undefined, from: Record<string, unknown> | null = tuned) => withoutCarriedWindows(overrides, from, catalog);

  it("are set by the user only when a fit changed them in Explore or the user typed them", () => {
    expect(carried({ ...tuned })).toEqual({ n_surface: 10 });
    const fitted = [[0, 70], [0, 130], "full"];
    expect(carried({ auc_windows_um: fitted }, { auc_windows_um: fitted })).toEqual({ auc_windows_um: fitted });
    // typed in the experiment since they came over, or not from Explore at all (a manifest's)
    expect(carried({ auc_windows_um: [[0, 50], "full"] })).toHaveProperty("auc_windows_um");
    expect(carried({ ...tuned }, null)).toEqual(tuned);
    expect(carried(undefined)).toBeUndefined();
    expect(carried({ n_surface: 10 })).toEqual({ n_surface: 10 });
  });

  it("hold Run when Explore's unfitted windows come back unchanged, until they are fitted again", async () => {
    headers = new Map([["/d/a1.tif", read("/d/a1.tif", 41, 5)], ["/d/a2.tif", read("/d/a2.tif", 11, 10)]]);
    fit.mockClear();
    fit.mockImplementationOnce((values) => Promise.resolve({ values: { ...values, auc_windows_um: values.auc_windows_um }, reference_um: [10, 10] }));
    const { result } = renderHook(() => useDepthWindows(settings, draft, true, { ...tuned }, tuned, catalog), { wrapper: wrap });
    await waitFor(() => expect(result.current.fitError).toMatch(/the engine answered without fitting them/));
    expect(fit).toHaveBeenLastCalledWith(settings, expect.anything(), ["n_surface"]);
    act(() => result.current.refit());
    await waitFor(() => expect(result.current.fitError).toBeNull());
    expect(result.current.settings.auc_windows_um).toEqual(FIT_100);
  });

  it("are fitted by Fit again after a fit that failed, never kept as the catalog's", async () => {
    headers = new Map([["/d/a1.tif", read("/d/a1.tif", 41, 5)], ["/d/a2.tif", read("/d/a2.tif", 11, 10)]]);
    fit.mockClear();
    fit.mockRejectedValueOnce(new Error("Failed to fetch")).mockRejectedValueOnce(new Error("Failed to fetch"));
    const { result } = renderHook(() => useDepthWindows(settings, draft, true, { ...tuned }, tuned, catalog), { wrapper: retrying() });
    await waitFor(() => expect(result.current.fitError).toMatch(/Failed to fetch/));
    expect(result.current.settings).toBe(settings);
    act(() => result.current.refit());
    await waitFor(() => expect(result.current.fitError).toBeNull());
    expect(result.current.settings.auc_windows_um).toEqual(FIT_100);
  });
});
