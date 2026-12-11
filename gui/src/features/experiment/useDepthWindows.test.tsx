import type { ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { StackHeader } from "@/api/types";
import type { Draft } from "./model";

let headers = new Map<string, StackHeader>();
vi.mock("./headers", () => ({ useHeaders: () => headers }));
const meta = vi.fn();
vi.mock("@/api/client", () => ({ api: { meta: (p: string) => meta(p) } }));
const { useDepthWindows } = await import("./useDepthWindows");

const read = (path: string, z: number, dz: number): StackHeader => ({ path, state: "read", reason: "", imaging: { shape: [1, z, 64, 64], voxel_um: [dz, 1, 1], calibrated: true, channels: [], constant: null } });
const stack = (path: string) => ({ id: path, path, label: null, role: "primary" as const, suggestion: null });
const draft: Draft = { folder: "/d", control: null, conditions: [{ id: "a", name: "A", color: 0, blanks: [], stacks: [stack("/d/a1.tif"), stack("/d/a2.tif")] }] };
const wrap = ({ children }: { children: ReactNode }) => <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>;
const settings = { auc_windows_um: [[0, 100], [0, 200], "full"] };

describe("a depth experiment's windows", () => {
  it("are fitted to the shallowest stack from the headers alone, and say how deep for the run's record", () => {
    headers = new Map([["/d/a1.tif", read("/d/a1.tif", 41, 5)], ["/d/a2.tif", read("/d/a2.tif", 11, 10)]]);
    const { result } = renderHook(() => useDepthWindows(settings, draft, true, undefined), { wrapper: wrap });
    expect(result.current.pending).toBe(false);
    expect(result.current.fittedTo).toBe(100);
    expect(result.current.settings.auc_windows_um).toEqual([[0, 50], [0, 100], "full"]);
    expect(meta).not.toHaveBeenCalled();
    // windows the user set stay as set: nothing was fitted
    const set = renderHook(() => useDepthWindows(settings, draft, true, { auc_windows_um: "0-50" }), { wrapper: wrap });
    expect(set.result.current.fittedTo).toBeNull();
  });

  it("offer to leave out the stacks a window set by hand reaches past, the deepest window's first", () => {
    headers = new Map([["/d/a1.tif", read("/d/a1.tif", 41, 5)], ["/d/a2.tif", read("/d/a2.tif", 11, 10)]]);
    const { result } = renderHook(() => useDepthWindows(settings, draft, true, settings), { wrapper: wrap });
    // a2 reaches 100 µm: past the 0–200 µm window only
    expect(result.current.shallow).toEqual([{ window: "0–200", ids: ["/d/a2.tif"], text: result.current.deep[0] }]);
    // fitted windows reach no stack: nothing to leave out
    expect(renderHook(() => useDepthWindows(settings, draft, true, undefined), { wrapper: wrap }).result.current.shallow).toEqual([]);
  });

  it("record no fit when the windows already lie within the shallowest stack: nothing was changed", () => {
    headers = new Map([["/d/a1.tif", read("/d/a1.tif", 41, 12)], ["/d/a2.tif", read("/d/a2.tif", 21, 24)]]);
    const { result } = renderHook(() => useDepthWindows(settings, draft, true, undefined), { wrapper: wrap });
    expect(result.current.pending).toBe(false);
    expect(result.current.settings).toBe(settings);
    expect(result.current.fittedTo).toBeNull();
  });

  it("wait while a stack's depth is unknown, and leave a stack that cannot be read out", () => {
    headers = new Map([["/d/a1.tif", read("/d/a1.tif", 41, 5)]]);
    const { result, rerender } = renderHook(() => useDepthWindows(settings, draft, true, undefined), { wrapper: wrap });
    expect(result.current.pending).toBe(true);
    expect(result.current.fittedTo).toBeNull();
    headers = new Map([...headers, ["/d/a2.tif", { path: "/d/a2.tif", state: "unreadable", reason: "the file is empty", imaging: null } as StackHeader]]);
    rerender();
    expect(result.current.pending).toBe(false);
    // a1 alone: 200 µm deep, so the 0-200 µm window fits and nothing changes
    expect(result.current.fittedTo).toBeNull();
    expect(result.current.settings).toBe(settings);
  });
});
