import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { ApiError } from "@/api/client";
import type { Analysis, Listing, PreviewOut, StackMeta } from "@/api/types";
import { useApp } from "@/app/store";
import { AnalyzePanel } from "./AnalyzePanel";
import { useAnalyze } from "./analyzeStore";

const { api } = vi.hoisted(() => ({
  api: {
    analyses: vi.fn(),
    meta: vi.fn(),
    files: vi.fn(),
    health: vi.fn(),
    preview: vi.fn(),
    roots: vi.fn(),
    dataset: vi.fn(),
    stackHeaders: vi.fn(),
  },
}));
vi.mock("@/api/client", async (orig) => ({ ...(await orig<typeof import("@/api/client")>()), api }));

const num = (name: string, def: number) => ({ name, label: name, help: "", kind: "number", default: def, min: 0, max: 10, step: 0.1, unit: null, choices: null, choice_labels: null, advanced: false, invert: false });
const ANALYSES = [
  { id: "domains", title: "Bright regions in a material", summary: "Count regions.", input: "manifest", needs: "", uses_blank: true, previewable: true, tested_metrics: [], manifest_fields: ["channel", "params"], preview_fields: ["channel", "params"], params: [{ ...num("channel", 0), kind: "channel" }, { ...num("enrich", 1.3), group: "params" }] },
  { id: "viability", title: "Live/Dead viability", summary: "Live and dead.", input: "manifest", needs: "", uses_blank: false, previewable: false, found_classes: ["live", "dead"], tested_metrics: [], manifest_fields: ["seg"], preview_fields: ["min_size"], params: [{ ...num("min_size", 20), group: "seg" }] },
] as unknown as Analysis[];
const STACK = "/data/Agar/dextran 1.oib";
const META: StackMeta = { path: STACK, name: "dextran 1.oib", shape: [1, 24, 96, 96], dtype: "uint16", voxel_size_um: [4.8, 2.5, 2.5], voxel_size_source: "file", channels: [{ index: 0, name: "FITC", display_min: 0, display_max: 1 }], warnings: ["No z calibration in the file."] };
const LISTING: Listing = {
  path: "/data/Agar",
  parent: "/data",
  entries: ["control.oib", "dextran 1.oib", "dextran 2.oib"].map((name) => ({ name, path: `/data/Agar/${name}`, kind: "volume", size: 1, modified: 0, format: "oib", reader_missing: null })),
};
const OUT: PreviewOut = {
  id: "p1",
  seconds: 2.4,
  shape: [4, 8, 8],
  scale: 2,
  summary: { n_domains: 2, n_domains_untruncated: 2, n_domains_large: 1, median_enrichment: 2.46 },
  table: [
    { label: 1, eq_diameter_um: 58, depth_um: 50, z_um: 50.2, enrichment: 2.4, sphericity: 0.92, truncated: false },
    { label: 2, eq_diameter_um: 31, depth_um: 20, z_um: 96, enrichment: 2.5, sphericity: 0.8, truncated: true },
  ],
  // a preview's notes start from the stack's own (`preview.py`), so the panel shows the preview's alone
  warnings: META.warnings,
};

function renderPanel() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <Routes>
          <Route path="/" element={<AnalyzePanel />} />
          <Route path="/experiment" element={<p>Experiment page</p>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  api.analyses.mockResolvedValue(ANALYSES);
  api.meta.mockResolvedValue(META);
  api.files.mockResolvedValue(LISTING);
  api.health.mockResolvedValue({ status: "ok", version: "0.9.1" });
  api.preview.mockResolvedValue(OUT);
  api.roots.mockResolvedValue({ roots: ["/data"], workdir: "/work" });
  api.dataset.mockImplementation(async (p: string) => ({ path: p.replace(/\/[^/]*$/, "") }));
  api.stackHeaders.mockImplementation(async (paths: string[]) => paths.map((path) => ({ path, state: "unknown", reason: "", imaging: null })));
  useApp.setState({ stackPath: null, overlay: null, pendingRun: null, index: { z: 0, y: 0, x: 0 } });
  useAnalyze.setState({ analysis: null, owner: null, claim: false, chosenFor: {}, values: {}, blanks: {}, fromRun: null });
  window.localStorage.clear(); // the analysis chosen last is remembered
});
afterEach(() => vi.clearAllMocks());

describe("AnalyzePanel", () => {
  it("teaches what to do when no stack is open", () => {
    renderPanel();
    expect(screen.getByText("Open a stack from the library to analyse it here.")).toBeInTheDocument();
  });

  // a slow stack leaves the panel waiting for seconds: it says what for, in words anyone can read, not only to a screen reader
  it("says in visible words what it waits for", () => {
    api.analyses.mockReturnValue(new Promise(() => undefined));
    useApp.setState({ stackPath: STACK });
    renderPanel();
    const waiting = screen.getByRole("status");
    expect(waiting).toHaveTextContent("Loading analyses");
    expect(within(waiting).getByText("Loading analyses")).not.toHaveClass("visually-hidden");
  });

  // the engine could not say the dataset (busy, or a request dropped while macOS asked for the folder), and no opened
  // folder holds the stack: the stack's own folder stands for it, never the skeleton for good
  it("opens on an analysis when the stack's dataset could not be read", async () => {
    api.dataset.mockRejectedValue(new ApiError(403, "FluoroStats may not read this folder."));
    useApp.setState({ stackPath: STACK });
    renderPanel();
    expect(await screen.findByRole("combobox", { name: /^Change analysis/ }, { timeout: 3000 })).toHaveValue("domains");
    // the failure is kept: the views the panel mounts do not ask again, each ask hiding the panel until it fails
    const asked = api.dataset.mock.calls.length;
    await new Promise((r) => setTimeout(r, 300));
    expect(api.dataset).toHaveBeenCalledTimes(asked);
    expect(screen.getByRole("combobox", { name: /^Change analysis/ })).toBeInTheDocument();
  });

  // the stack's folder stood in for the dataset: said in a line, with a way to ask the engine again
  it("says when it shows the stack's folder for want of its dataset, and asks again on Retry", async () => {
    const answer = api.dataset.getMockImplementation()!;
    api.dataset.mockRejectedValue(new ApiError(403, "FluoroStats may not read this folder."));
    useApp.setState({ stackPath: STACK });
    renderPanel();
    const note = await screen.findByText(/Couldn’t read the whole dataset; showing this folder only/, {}, { timeout: 3000 });
    const asked = api.dataset.mock.calls.length;
    api.dataset.mockImplementation(answer);
    fireEvent.click(within(note).getByRole("button", { name: "Retry" }));
    await waitFor(() => expect(screen.queryByText(/Couldn’t read the whole dataset/)).not.toBeInTheDocument());
    expect(api.dataset.mock.calls.length).toBeGreaterThan(asked);
    expect(await screen.findByRole("combobox", { name: /^Change analysis/ })).toHaveValue("domains");
  });

  // Retry found the stack's real dataset (a folder above its own): the same stack, so what was tuned on it is kept
  it("keeps the settings tuned on the stack's folder when Retry finds its dataset", async () => {
    api.dataset.mockRejectedValue(new ApiError(403, "FluoroStats may not read this folder."));
    useApp.setState({ stackPath: STACK });
    renderPanel();
    const note = await screen.findByText(/Couldn’t read the whole dataset/, {}, { timeout: 3000 });
    await screen.findByRole("combobox", { name: /^Change analysis/ });
    act(() => useAnalyze.getState().setValues("domains", { channel: 0, enrich: 2 }));
    api.dataset.mockResolvedValue({ path: "/data" });
    fireEvent.click(within(note).getByRole("button", { name: "Retry" }));
    await waitFor(() => expect(useAnalyze.getState().owner).toBe("/data"));
    expect(await screen.findByRole("combobox", { name: /^Change analysis/ })).toHaveValue("domains");
    expect(useAnalyze.getState().values.domains).toEqual({ channel: 0, enrich: 2 });
  });

  it("previews the chosen analysis with the suggested blank, shows results and draws the overlay", async () => {
    useApp.setState({ stackPath: STACK });
    renderPanel();
    await waitFor(() => expect(api.preview).toHaveBeenCalledTimes(1), { timeout: 2000 });
    expect(api.preview.mock.calls[0]![0]).toBe("domains");
    expect(api.preview.mock.calls[0]![1]).toMatchObject({ path: STACK, blank: "/data/Agar/control.oib", channel: 0, params: { enrich: 1.3 } });
    expect(await screen.findByRole("group", { name: "Structures summary" })).toBeInTheDocument();
    expect(screen.getByText("No z calibration in the file.")).toBeInTheDocument();
    expect(useApp.getState().overlay).toEqual({ previewId: "p1", analysis: "domains", scale: 2, shape: [4, 8, 8], visible: true, label: "Bright regions (1.3×)" });
    expect(screen.getByText(/its condition's blank stack subtracted/, { selector: "p" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("row", { name: /Structure 1/ }));
    expect(useApp.getState().index.z).toBe(10);
  });

  it("says a blank in one sentence: no readout, no blank of its own, no empty Results (r13 walk-2 L13)", async () => {
    useApp.setState({ stackPath: "/data/Agar/no dye.oib" });
    renderPanel();
    expect(await screen.findByText(/^This is a blank: it is subtracted from the dye stacks, not measured\./)).toBeInTheDocument();
    expect(screen.queryByText("Not measured on this stack.")).toBeNull();
    expect(screen.queryByRole("heading", { name: "Results" })).toBeNull();
    expect(screen.queryByRole("combobox", { name: /^Blank/ })).toBeNull();
    expect(api.preview).not.toHaveBeenCalled();
  });

  it("pins the key numbers under the preview status and updates them as a setting moves", async () => {
    useApp.setState({ stackPath: STACK });
    renderPanel();
    const live = await screen.findByLabelText("Live results");
    await waitFor(() => expect(within(live).getByText("Structures found").nextSibling).toHaveTextContent("2"));

    api.preview.mockResolvedValue({ ...OUT, id: "p2", summary: { ...OUT.summary, n_domains: 7 } });
    fireEvent.change(screen.getByRole("slider", { name: "enrich" }), { target: { value: "1.6" } });
    await waitFor(() => expect(within(live).getByText("Structures found").nextSibling).toHaveTextContent("7"), { timeout: 2000 });
    expect(api.preview.mock.calls.at(-1)![1]).toMatchObject({ params: { enrich: 1.6 } });
    expect(useApp.getState().overlay?.label).toBe("Bright regions (1.6×)");
    // and says, in one sentence, what the change did
    expect(screen.getByText("With enrich at 1.6 instead of 1.3, structures found rose by 5.")).toBeInTheDocument();
  });

  it("hands the counts of each slice to the depth column beside the image", async () => {
    api.preview.mockResolvedValue({ ...OUT, per_slice: [0, 1, 2, 1] });
    useApp.setState({ stackPath: STACK });
    renderPanel();
    await waitFor(() => expect(useApp.getState().overlay?.perSlice).toEqual([0, 1, 2, 1]), { timeout: 2000 });
  });

  it("keeps the user's overlay visibility and opacity when the same analysis re-previews", async () => {
    useApp.setState({ stackPath: STACK });
    renderPanel();
    await waitFor(() => expect(useApp.getState().overlay?.previewId).toBe("p1"), { timeout: 2000 });
    useApp.setState((st) => ({ overlay: st.overlay && { ...st.overlay, visible: false, opacity: 0.4 } }));

    api.preview.mockResolvedValue({ ...OUT, id: "p2" });
    fireEvent.change(screen.getByRole("slider", { name: "enrich" }), { target: { value: "1.6" } });
    await waitFor(() => expect(useApp.getState().overlay?.previewId).toBe("p2"), { timeout: 2000 });
    expect(useApp.getState().overlay).toMatchObject({ visible: false, opacity: 0.4, label: "Bright regions (1.6×)" });
  });

  it("says plainly when an analysis has no live preview, and clears the overlay", async () => {
    useApp.setState({ stackPath: STACK });
    renderPanel();
    await waitFor(() => expect(useApp.getState().overlay).not.toBeNull(), { timeout: 2000 });
    fireEvent.change(screen.getByRole("combobox", { name: /^Change analysis/ }), { target: { value: "viability" } });
    expect(screen.getByText("No live preview for this analysis yet.")).toBeInTheDocument();
    expect(useApp.getState().overlay).toBeNull();
  });

  it("shows the server's error with a fix", async () => {
    const { ApiError } = await import("@/api/client");
    api.preview.mockRejectedValue(new ApiError(422, "blank control.oib: channel 0 is out of range"));
    useApp.setState({ stackPath: STACK });
    renderPanel();
    const alert = await screen.findByRole("alert", {}, { timeout: 2000 });
    expect(within(alert).getByText(/channel 0 is out of range/)).toBeInTheDocument();
    expect(within(alert).getByText(/then update the preview/)).toBeInTheDocument();
  });

  it("picks the default analysis once: opening another stack never swaps it", async () => {
    const OTHER = "/data/Agar/dextran 2.oib";
    const channels = (names: string[]) => names.map((name, index) => ({ index, name, display_min: 0, display_max: 1 }));
    api.meta.mockImplementation(async (p: string) => ({ ...META, path: p, shape: [2, 24, 96, 96], channels: channels(p === STACK ? ["Alexa Fluor 488", "PI"] : ["DAPI", "Alexa Fluor 647"]) }));
    useApp.setState({ stackPath: STACK });
    renderPanel();
    const picker = await screen.findByRole("combobox", { name: /^Change analysis/ });
    expect(picker).toHaveValue("viability");
    useApp.setState({ stackPath: OTHER });
    await waitFor(() => expect(api.meta).toHaveBeenCalledWith(OTHER));
    expect(await screen.findByRole("combobox", { name: /^Change analysis/ })).toHaveValue("viability");
    // the default is not a choice: the next Explore still opens by the data
    expect(window.localStorage.getItem("fluorostats.lastAnalysis")).toBeNull();
  });

  it("settles the default once per dataset: another dataset opens on its own default, a choice is kept for its dataset", async () => {
    const Cells = "/data/Cells/day 1.oib";
    const channels = (names: string[]) => names.map((name, index) => ({ index, name, display_min: 0, display_max: 1 }));
    api.meta.mockImplementation(async (p: string) => ({ ...META, path: p, shape: [2, 24, 96, 96], channels: channels(p === Cells ? ["Alexa Fluor 488", "PI"] : ["FITC"]) }));
    api.files.mockImplementation(async (folder: string) => ({ ...LISTING, path: folder, entries: [] }));
    const picker = () => screen.getByRole("combobox", { name: /^Change analysis/ });
    useApp.setState({ stackPath: STACK });
    renderPanel();
    expect(await screen.findByRole("combobox", { name: /^Change analysis/ })).toHaveValue("domains");
    // another dataset: its own default, and nothing tuned on the first comes with it
    useAnalyze.getState().setValues("domains", { channel: 0, enrich: 2 });
    useApp.setState({ stackPath: Cells });
    await waitFor(() => expect(picker()).toHaveValue("viability"));
    expect(useAnalyze.getState().values).toEqual({});
    // a choice made on Cells is Cells's: kept when Cells is opened again after another dataset
    fireEvent.change(picker(), { target: { value: "domains" } });
    window.localStorage.clear(); // the first dataset opens by its data, not by the choice remembered for the next launch
    useApp.setState({ stackPath: STACK });
    await waitFor(() => expect(useAnalyze.getState().owner).toBe("/data/Agar"));
    useApp.setState({ stackPath: Cells });
    await waitFor(() => expect(useAnalyze.getState().owner).toBe("/data/Cells"));
    expect(picker()).toHaveValue("domains");
  });

  it("keeps a run's analysis and settings when its stack is opened from the run", async () => {
    useAnalyze.getState().applyRun({ name: "run 1", analysis: "viability", stack: STACK }, { min_size: 30 }, null);
    useApp.setState({ stackPath: STACK });
    renderPanel();
    expect(await screen.findByRole("combobox", { name: /^Change analysis/ })).toHaveValue("viability");
    await waitFor(() => expect(useAnalyze.getState().owner).toBe("/data/Agar"));
    expect(useAnalyze.getState().values.viability).toEqual({ min_size: 30 });
  });

  it("hands the settings and blank to Experiment", async () => {
    useApp.setState({ stackPath: STACK });
    renderPanel();
    await screen.findByRole("combobox", { name: /^Change analysis/ });
    await waitFor(() => expect(api.files).toHaveBeenCalled());
    await screen.findByRole("option", { name: "control.oib" });
    fireEvent.click(screen.getByRole("button", { name: "Set up the experiment" }));
    expect(useApp.getState().pendingRun).toEqual({ analysis: "domains", settings: { channel: 0, enrich: 1.3, blank: "/data/Agar/control.oib" }, stackPath: STACK, changed: false });
    expect(await screen.findByText("Experiment page")).toBeInTheDocument();
  });
});
