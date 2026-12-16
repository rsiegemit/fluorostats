import type { ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import type { Draft } from "./draft";

const { submitJob } = vi.hoisted(() => ({ submitJob: vi.fn() }));
vi.mock("@/api/client", async (orig) => ({ ...(await orig<typeof import("@/api/client")>()), api: { submitJob, savePrefs: vi.fn().mockResolvedValue(undefined) } }));
const { ApiError } = await import("@/api/client");
const { useSubmitRun } = await import("./useSubmitRun");

const draft: Draft = { folder: "/lab/Gel set", control: null, conditions: [{ id: "a", name: "A", color: 0, blanks: [], stacks: [{ id: "s", path: "/lab/Gel set/a1.tif", label: null, role: "primary", suggestion: null }] }] };
const wrap = ({ children }: { children: ReactNode }) => (
  <MemoryRouter>
    <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>
  </MemoryRouter>
);
const request = (outputDir: string | null) => ({ kind: "depth" as const, blocked: null, manifestKind: "depth" as const, manifest: null, title: "Run", outputDir, settings: {}, draft, analysis: undefined, channels: [] });
const refusal = () => new ApiError(409, "“FluoroStats depth …” is inside “Gel set”, a folder this run reads its data from.", [], "data_folder");
const sent = (call: number) => submitJob.mock.calls[call]![0] as { output_dir: string | null; confirm_output: string | null };

describe("a run's output folder inside its data", () => {
  it("writes exactly the folder shown before the run, and agrees to that folder only", async () => {
    const shown = "/lab/Gel set/FluoroStats depth 2026-12-11 082203 1iqn";
    submitJob.mockRejectedValueOnce(refusal()).mockResolvedValueOnce({ id: "j1" });
    const { result } = renderHook(() => useSubmitRun(request(shown)), { wrapper: wrap });
    await act(() => result.current.run());
    expect(sent(0)).toMatchObject({ output_dir: shown, confirm_output: null });
    expect(result.current.dataAsk).toContain("a folder this run reads its data from");
    await act(async () => result.current.confirmDataFolder());
    expect(sent(1)).toMatchObject({ output_dir: shown, confirm_output: shown });
  });

  it("runs it again with the app's runs when the user keeps the files there", async () => {
    submitJob.mockReset().mockRejectedValueOnce(refusal()).mockResolvedValueOnce({ id: "j3" });
    const shown = "/lab/Gel set/FluoroStats depth 2026-12-11 082203 1iqn";
    const { result } = renderHook(() => useSubmitRun(request(shown)), { wrapper: wrap });
    await act(() => result.current.run());
    await act(async () => result.current.keepInRuns());
    expect(sent(1)).toMatchObject({ output_dir: null, confirm_output: null });
  });

  it("drops the question, and its agreement, as soon as the output folder changes", async () => {
    submitJob.mockReset().mockRejectedValueOnce(refusal()).mockResolvedValueOnce({ id: "j2" });
    const inData = "/lab/Gel set/FluoroStats depth 2026-12-11 082203 1iqn";
    const { result, rerender } = renderHook(({ dir }) => useSubmitRun(request(dir)), { wrapper: wrap, initialProps: { dir: inData as string | null } });
    await act(() => result.current.run());
    expect(result.current.dataAsk).not.toBeNull();
    const elsewhere = "/lab/out/FluoroStats depth 2026-12-11 082310 k3f9";
    rerender({ dir: elsewhere });
    expect(result.current.dataAsk).toBeNull();
    // a stale answer agrees to nothing: never the old folder inside the data
    await act(async () => result.current.confirmDataFolder());
    expect(submitJob).toHaveBeenCalledTimes(1);
    await act(() => result.current.run());
    expect(sent(1)).toMatchObject({ output_dir: elsewhere, confirm_output: null });
  });
});
