import { act, renderHook } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { vi } from "vitest";
import type { Manifest } from "@/api/types";
import type { Draft } from "./model";

const saveFile = vi.fn(async (_b: Blob, _n: string): Promise<string | null> => "/home/me/Documents/x.json");
const notify = vi.fn(async () => {});
vi.mock("@/lib/host", () => ({ host: { desktop: true, saveFile: (b: Blob, n: string) => saveFile(b, n), notify: (...a: unknown[]) => notify(...(a as [])) } }));
vi.mock("./naming", () => ({ dataFolder: () => "/d/Gel study", defaultSavePath: () => "/d/Gel study/fluorostats experiment.json", SAVE_NAME: "fluorostats experiment.json" }));

const { useSaveExperiment } = await import("./useSaveExperiment");
const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>;

describe("Save Experiment in the desktop app", () => {
  it("opens the system's Save sheet named after the dataset, never a typed path inside the data", async () => {
    const manifest = { groups: [] } as unknown as Manifest;
    const { result } = renderHook(() => useSaveExperiment("depth", manifest, {} as Draft, null), { wrapper });
    await act(async () => result.current.toggle());
    expect(saveFile).toHaveBeenCalledTimes(1);
    expect(saveFile.mock.calls[0]![1]).toBe("Gel study experiment.json");
    expect(saveFile.mock.calls[0]![0].type).toBe("application/json");
    expect(result.current.save.open).toBe(false);
  });

  it("says a failed save as an error", async () => {
    saveFile.mockRejectedValueOnce(new Error("disk full"));
    const { result } = renderHook(() => useSaveExperiment("depth", { groups: [] } as unknown as Manifest, {} as Draft, null), { wrapper });
    await act(async () => result.current.toggle());
    await act(async () => {});
    expect(notify).toHaveBeenCalledWith("The experiment could not be saved: disk full", "error");
  });
});
