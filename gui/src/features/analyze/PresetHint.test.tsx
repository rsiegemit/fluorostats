import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { vi } from "vitest";
import { api } from "@/api/client";
import type { Analysis } from "@/api/types";
import { DISMISSED_KEPT, PresetHint } from "./PresetHint";

const ANALYSIS = {
  id: "quant3d",
  params: [
    { name: "preset", label: "Preset", kind: "choice", default: "none", choices: ["none", "dense_nuclei"] },
    { name: "channel", label: "Channel", kind: "channel", default: null },
    { name: "threshold", label: "Signal threshold", kind: "choice", default: "otsu", choices: ["otsu", "consensus"] },
  ],
  preview_fields: ["channel", "threshold"],
  presets: { dense_nuclei: { label: "Dense nuclei (spheroids)", settings: { threshold: "consensus", bg_radius_um: 8 }, evidence: "", summary: "" } },
} as unknown as Analysis;
const STACK = "/data/spheroids/s1.tif";

const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>;
const hint = (props: Partial<Parameters<typeof PresetHint>[0]> = {}) => (
  <PresetHint analysis={ANALYSIS} values={{ preset: "none", channel: 2, threshold: "otsu" }} stackPath={STACK} onApply={() => {}} {...props} />
);

describe("PresetHint", () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => vi.restoreAllMocks());

  it("suggests the preset for a stack the engine judges dense, and Apply sets it as the menu does", async () => {
    const ask = vi.spyOn(api, "presetHint").mockResolvedValue({ preset: "dense_nuclei", seconds: 0.1 });
    const onApply = vi.fn();
    render(hint({ onApply }), { wrapper });
    const note = await screen.findByRole("status");
    expect(note.textContent).toContain("Looks like dense nuclei. Try the Dense nuclei (spheroids) preset.");
    // a suggestion, not a problem: no mark before the sentence
    expect(note.querySelector('[aria-hidden="true"]')).toBeNull();
    // only what the check reads is sent: the stack and its channel, never the other settings
    expect(ask).toHaveBeenCalledWith({ path: STACK, channel: 2, time_points: undefined, pixel_size_um: undefined, z_step_um: undefined });
    fireEvent.click(screen.getByRole("button", { name: "Apply" }));
    expect(onApply).toHaveBeenCalledWith({ preset: "dense_nuclei", threshold: "consensus", bg_radius_um: 8 });
  });

  it("is dismissed for the folder, and stays dismissed there", async () => {
    const ask = vi.spyOn(api, "presetHint").mockResolvedValue({ preset: "dense_nuclei", seconds: 0.1 });
    const { unmount } = render(hint(), { wrapper });
    fireEvent.click(await screen.findByRole("button", { name: /Dismiss/ }));
    expect(screen.queryByRole("status")).toBeNull();
    unmount();
    ask.mockClear();
    render(hint({ stackPath: "/data/spheroids/s2.tif" }), { wrapper });
    expect(ask).not.toHaveBeenCalled();
    // another folder is asked about
    render(hint({ stackPath: "/data/other/s1.tif" }), { wrapper });
    await waitFor(() => expect(ask).toHaveBeenCalledTimes(1));
  });

  it("says nothing with the preset already on, for an analysis without it, or for a stack not judged dense", async () => {
    const ask = vi.spyOn(api, "presetHint").mockResolvedValue({ preset: null, seconds: 0.1 });
    render(hint({ values: { preset: "dense_nuclei" } }), { wrapper });
    render(hint({ analysis: { ...ANALYSIS, presets: {} } }), { wrapper });
    render(hint({ stackPath: null }), { wrapper });
    expect(ask).not.toHaveBeenCalled();
    render(hint(), { wrapper });
    await waitFor(() => expect(ask).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("takes the dismissal's folder when given (an experiment's); blocked storage hides it until the next launch", async () => {
    vi.spyOn(api, "presetHint").mockResolvedValue({ preset: "dense_nuclei", seconds: 0.1 });
    localStorage.setItem("fluorostats.presetHintDismissed", "{not json");
    render(hint({ folder: "/data" }), { wrapper });
    fireEvent.click(await screen.findByRole("button", { name: /Dismiss/ }));
    expect(JSON.parse(localStorage.getItem("fluorostats.presetHintDismissed") ?? "")).toEqual(["/data"]);
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    render(hint({ folder: "/elsewhere" }), { wrapper });
    fireEvent.click(await screen.findByRole("button", { name: /Dismiss/ }));
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("keeps only the latest dismissed folders", async () => {
    vi.spyOn(api, "presetHint").mockResolvedValue({ preset: "dense_nuclei", seconds: 0.1 });
    const many = Array.from({ length: DISMISSED_KEPT }, (_, i) => `/old/${i}`);
    localStorage.setItem("fluorostats.presetHintDismissed", JSON.stringify(many));
    render(hint({ folder: "/new" }), { wrapper });
    fireEvent.click(await screen.findByRole("button", { name: /Dismiss/ }));
    const kept = JSON.parse(localStorage.getItem("fluorostats.presetHintDismissed") ?? "") as string[];
    expect([kept.length, kept[0], kept.at(-1)]).toEqual([DISMISSED_KEPT, "/old/1", "/new"]);
  });
});
