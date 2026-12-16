import { renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { vi } from "vitest";
import { api } from "@/api/client";
import { useStartsAboveGel } from "./SurfaceHint";

const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>;

describe("the surface check of a depth experiment", () => {
  it("reads a time-lapse at the time the run measures, and again once the time question is answered", async () => {
    // the engine judges the profile it measured from the first slice (`depth.starts_above_surface`)
    const preview = vi.spyOn(api, "preview").mockResolvedValue({ profile: { raw_mean: [1, 1, 1] }, surface: { starts_above_surface: false } } as never);
    const { result, rerender } = renderHook(({ settings }) => useStartsAboveGel(["/d/A/a1.tif"], settings, true), { wrapper, initialProps: { settings: {} as Record<string, unknown> } });
    await waitFor(() => expect(preview).toHaveBeenCalledTimes(1));
    expect(preview.mock.calls[0]![1]).toMatchObject({ path: "/d/A/a1.tif", surface: "first_slice", time_points: "first" });
    await waitFor(() => expect(result.current.checking).toBe(false));
    expect(result.current.above).toEqual([]);
    preview.mockResolvedValue({ profile: { raw_mean: [1, 1, 1] }, surface: { starts_above_surface: true } } as never);
    rerender({ settings: { time_points: "max" } });
    await waitFor(() => expect(preview).toHaveBeenCalledTimes(2));
    expect(preview.mock.calls[1]![1]).toMatchObject({ time_points: "max" });
    await waitFor(() => expect(result.current.above).toEqual(["/d/A/a1.tif"]));
    preview.mockRestore();
  });
});
