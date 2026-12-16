import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import { api } from "@/api/client";
import { defaultChannels, useApp } from "@/app/store";
import { useChannelShortcuts } from "./useChannelShortcuts";

const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>;

describe("the channel keys", () => {
  it("toggle a channel that exists and leave the rest", () => {
    useApp.setState({ channels: defaultChannels(2) });
    const { result } = renderHook(() => useChannelShortcuts("/s.tif"), { wrapper });
    act(() => result.current.toggle(1));
    act(() => result.current.toggle(5));
    expect(useApp.getState().channels.map((c) => c.visible)).toEqual([true, false]);
  });

  it("auto-contrast stretches each shown channel to its histogram's 0.1–99.9 % range", async () => {
    // channel 0: everything between 10 and 200; channel 1 hidden
    const counts = Array.from({ length: 256 }, (_, i) => (i >= 10 && i <= 200 ? 1 : 0));
    const histogram = vi.spyOn(api, "histogram").mockResolvedValue({ counts } as Awaited<ReturnType<typeof api.histogram>>);
    useApp.setState({ channels: defaultChannels(2).map((c, i) => ({ ...c, visible: i === 0 })) });
    const { result } = renderHook(() => useChannelShortcuts("/s.tif"), { wrapper });
    act(() => result.current.auto());
    await waitFor(() => expect(useApp.getState().channels[0]).toMatchObject({ min: 10, max: 200 }));
    expect(useApp.getState().channels[1]).toMatchObject({ min: 0, max: 255 });
    expect(histogram).toHaveBeenCalledTimes(1);
    histogram.mockRestore();
  });
});
