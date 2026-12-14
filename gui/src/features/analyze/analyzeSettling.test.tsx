// Release regressions of Explore's analysis (review rounds 9 and 10): the analysis settled for a dataset is kept while the
// user steps through its stacks, even stacks whose channel names differ and a setting already moved, and a dataset
// opened later settles its own, dropping what was tuned on the one before.

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import type { Analysis, Listing, PreviewOut, StackMeta } from "@/api/types";
import { useApp } from "@/app/store";
import { AnalyzePanel } from "./AnalyzePanel";
import { useAnalyze } from "./analyzeStore";

const { api } = vi.hoisted(() => ({ api: { analyses: vi.fn(), meta: vi.fn(), files: vi.fn(), health: vi.fn(), preview: vi.fn(), roots: vi.fn(), dataset: vi.fn(), stackHeaders: vi.fn() } }));
vi.mock("@/api/client", async (orig) => ({ ...(await orig<typeof import("@/api/client")>()), api }));

const num = (name: string, def: number) => ({ name, label: name, help: "", kind: "number", default: def, min: 0, max: 100, step: 1, unit: null, choices: null, choice_labels: null, advanced: false, invert: false });
const ANALYSES = [
  { id: "quant3d", title: "3D network and coverage", summary: "Network.", input: "folder", needs: "", uses_blank: false, previewable: false, tested_metrics: [], manifest_fields: [], preview_fields: [], params: [num("min_size", 20)] },
  { id: "viability", title: "Live/Dead viability", summary: "Live and dead.", input: "manifest", needs: "", uses_blank: false, previewable: false, found_classes: ["live", "dead"], tested_metrics: [], manifest_fields: ["seg"], preview_fields: ["min_size"], params: [{ ...num("min_size", 20), group: "seg" }] },
] as unknown as Analysis[];

const CELLS = "/data/Cells";
const FIRST = `${CELLS}/day 1 (1).oib`;
const ODD = `${CELLS}/day 5 (1).oib`;
const channels = (names: string[]) => names.map((name, index) => ({ index, name, display_min: 0, display_max: 1 }));
const META = (path: string, names: string[]): StackMeta => ({ path, name: path.split("/").pop()!, shape: [2, 24, 96, 96], dtype: "uint16", voxel_size_um: [4.8, 2.5, 2.5], voxel_size_source: "file", channels: channels(names), warnings: [] });
const LISTING = (folder: string): Listing => ({
  path: folder,
  parent: "/data",
  entries: ["day 1 (1).oib", "day 5 (1).oib"].map((name) => ({ name, path: `${folder}/${name}`, kind: "volume", size: 1, modified: 0, format: "oib", reader_missing: null })),
});

function renderPanel() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <Routes>
          <Route path="/" element={<AnalyzePanel />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const picker = () => screen.getByRole("combobox", { name: /^Change analysis/ });
/** Let the panel's reads of the stack just opened finish, so a swap that was going to happen has. */
const settle = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 60)));

beforeEach(() => {
  api.analyses.mockResolvedValue(ANALYSES);
  // the first stack names a live and a dead dye; the odd one a nuclear stain and a far-red dye
  api.meta.mockImplementation(async (p: string) => META(p, p === FIRST ? ["Alexa Fluor 488", "PI"] : ["DAPI", "Alexa Fluor 647"]));
  api.files.mockImplementation(async (folder: string) => LISTING(folder));
  api.health.mockResolvedValue({ status: "ok", version: "0.9.1" });
  api.preview.mockResolvedValue({ id: "p", seconds: 1, scale: 1, shape: [1, 1, 1], summary: {}, table: [], warnings: [] } satisfies PreviewOut);
  api.roots.mockResolvedValue({ roots: ["/data"], workdir: "/work" });
  api.dataset.mockImplementation(async (p: string) => ({ path: p.replace(/\/[^/]*$/, "") }));
  api.stackHeaders.mockImplementation(async (paths: string[]) => paths.map((path) => ({ path, state: "unknown", reason: "", imaging: null })));
  useApp.setState({ stackPath: null, overlay: null, pendingRun: null, index: { z: 0, y: 0, x: 0 } });
  useAnalyze.setState({ analysis: null, owner: null, claim: false, chosenFor: {}, values: {}, changed: {}, blanks: {}, fromRun: null });
  window.localStorage.clear();
});
afterEach(() => vi.clearAllMocks());

describe("Explore's analysis while the stacks of one dataset are opened", () => {
  it("stays on what the first stack settled, and on the settings moved, when the next stack's channel names differ", async () => {
    // Regression (r9 walk H1): the next stack's names (DAPI, far red) swapped Live/Dead for the general analysis under the user
    useApp.setState({ stackPath: FIRST });
    renderPanel();
    await waitFor(() => expect(picker()).toHaveValue("viability"));
    useAnalyze.getState().setValues("viability", { min_size: 40 });
    useApp.setState({ stackPath: ODD });
    await waitFor(() => expect(api.meta).toHaveBeenCalledWith(ODD));
    await settle();
    expect(picker()).toHaveValue("viability");
    expect(useAnalyze.getState().values.viability).toEqual({ min_size: 40 });
    // and going back changes nothing either
    useApp.setState({ stackPath: FIRST });
    await settle();
    expect(picker()).toHaveValue("viability");
    expect(window.localStorage.getItem("fluorostats.lastAnalysis")).toBeNull();
  });

  it("settles the next dataset on its own default, whatever the first dataset settled and was tuned to", async () => {
    // Regression (r10 desktop N1): the first dataset's analysis (and its settings) stuck to every dataset opened after it
    const other = "/data/Gels/day 1 (1).oib";
    api.meta.mockImplementation(async (p: string) => META(p, p === other ? ["FITC"] : ["Alexa Fluor 488", "PI"]));
    useApp.setState({ stackPath: FIRST });
    renderPanel();
    await waitFor(() => expect(picker()).toHaveValue("viability"));
    useAnalyze.getState().setValues("viability", { min_size: 40 });
    useApp.setState({ stackPath: other });
    await waitFor(() => expect(picker()).toHaveValue("quant3d"));
    expect(useAnalyze.getState().values).toEqual({});
    expect(useAnalyze.getState().owner).toBe("/data/Gels");
  });
});
