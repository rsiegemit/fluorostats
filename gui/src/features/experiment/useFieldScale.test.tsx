import type { ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { Draft } from "./draft";

const meta = vi.fn((path: string) => Promise.resolve({ path, shape: [1, 5, 512, 512], voxel_size_um: [2, 1, 1] }));
// the engine's fit as it answers for these stacks (`fit_defaults.fit_sizes`): the smallest structure scaled to the field
const fit = vi.fn((values: Record<string, unknown>) => Promise.resolve({ values: { ...values, min_diameter_um: 8 }, reference_um: [] }));
vi.mock("@/api/client", () => ({ api: { meta: (p: string) => meta(p), fit: (v: Record<string, unknown>) => fit(v) } }));
const { useFieldScale } = await import("./useFieldScale");

const stack = (path: string) => ({ id: path, path, label: null, role: "primary" as const, suggestion: null });
const draft: Draft = { folder: "/d", control: null, conditions: [{ id: "a", name: "A", color: 0, blanks: [], stacks: [stack("/d/a1.tif"), stack("/d/a2.tif")] }] };
const readable = new Set(["/d/a1.tif", "/d/a2.tif"]);
const settings = { min_diameter_um: 20 };
// the app's one retry of a failed query, without its wait; one client for the hook's renders
const retrying = () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: 1, retryDelay: 0 } } });
  return ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
};

describe("a bright-regions experiment's structure sizes", () => {
  // r37 app-real N1, the bright-regions side: a failed size fit let Run go ahead on the catalog's sizes with nothing said, as the depth windows' did
  it("are asked again after a failed fit, and wait meanwhile rather than run on the catalog's sizes", async () => {
    fit.mockClear();
    fit.mockRejectedValueOnce(new Error("503 Service Unavailable"));
    const { result } = renderHook(() => useFieldScale(settings, draft, readable, true, undefined, []), { wrapper: retrying() });
    await waitFor(() => expect(result.current.settings.min_diameter_um).toBe(8));
    expect(fit).toHaveBeenCalledTimes(2);
    expect(result.current).toMatchObject({ fitError: null, pending: false });
  });

  it("hold Run with the reason when the fit fails even asked again, until it is fitted again", async () => {
    fit.mockClear();
    fit.mockRejectedValueOnce(new Error("Could not connect to the server")).mockRejectedValueOnce(new Error("Could not connect to the server"));
    const { result } = renderHook(() => useFieldScale(settings, draft, readable, true, undefined, []), { wrapper: retrying() });
    await waitFor(() => expect(result.current.fitError).not.toBeNull());
    expect(fit).toHaveBeenCalledTimes(2);
    expect(result.current.fitError).toMatch(/^The structure sizes could not be fitted to the stacks \(Could not connect to the server\).*Fit again to run\.$/);
    // the catalog's sizes stay unfitted, which is what the hold is about: Run does not take them
    expect(result.current.pending).toBe(false);
    expect(result.current.settings).toBe(settings);
    act(() => result.current.refit());
    await waitFor(() => expect(result.current.fitError).toBeNull());
    expect(result.current.settings.min_diameter_um).toBe(8);
  });

  it("are never fitted, nor a fit failed, for an analysis that does not fit them", () => {
    fit.mockClear();
    const { result } = renderHook(() => useFieldScale(settings, draft, readable, false, undefined, []), { wrapper: retrying() });
    expect(result.current).toMatchObject({ settings, fitError: null, pending: false });
    expect(fit).not.toHaveBeenCalled();
  });
});
