import type { ReactNode } from "react";
import { renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { vi } from "vitest";
import type { Job, Run } from "@/api/types";

const api = vi.hoisted(() => ({ sweepFolder: vi.fn(), recordRepeat: vi.fn() }));
vi.mock("@/api/client", async (orig) => ({ ...(await orig<typeof import("@/api/client")>()), api }));
import { useInputMoved } from "./inputMoved";

const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{children}</QueryClientProvider>;
const job = { id: "j1", status: "succeeded" } as Job;
const run = { path: "/runs/a", config: { tool: "depth" } } as unknown as Run;

// Regression (r15 ood L20): a run whose input folder moved said so only once Repeat was pressed
describe("a run whose input folder moved", () => {
  it("says so in its header as it opens, for a job's run and a run opened from disk", async () => {
    api.sweepFolder.mockResolvedValue({ folder: null, why: null, refused: "the 6 stacks this run read are no longer there", missing: "/data/mv15_src" });
    const { result } = renderHook(() => useInputMoved(job, run, "/runs/a", "depth"), { wrapper });
    await waitFor(() => expect(result.current).toBe("input moved: “mv15_src” is no longer where this run read it"));
    api.recordRepeat.mockResolvedValue({ why: "gone", folder: null, folder_why: null, missing: "/data/other" });
    const opened = renderHook(() => useInputMoved(null, run, "/runs/b", "depth"), { wrapper });
    await waitFor(() => expect(opened.result.current).toMatch(/“other”/));
  });

  it("says nothing while the input is there, for a side run, or for a run still going", async () => {
    api.sweepFolder.mockResolvedValue({ folder: null, why: null });
    const here = renderHook(() => useInputMoved({ ...job, id: "j2" }, run, "/runs/c", "depth"), { wrapper });
    await waitFor(() => expect(api.sweepFolder).toHaveBeenCalledWith("j2"));
    expect(here.result.current).toBeNull();
    api.sweepFolder.mockClear();
    renderHook(() => useInputMoved({ ...job, id: "j3", status: "running" } as Job, run, "/runs/d", "depth"), { wrapper });
    renderHook(() => useInputMoved({ ...job, id: "j4" }, run, "/runs/e", "stats"), { wrapper });
    expect(api.sweepFolder).not.toHaveBeenCalled();
  });
});
