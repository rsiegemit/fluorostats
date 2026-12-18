import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import type { Analysis, Listing, PreviewEstimate, PreviewOut, StackMeta } from "@/api/types";
import { useApp } from "@/app/store";
import { AnalyzePanel } from "./AnalyzePanel";
import { useAnalyze } from "./analyzeStore";
import { memoryText, poolingText, regionSize } from "./budgetText";

const { api } = vi.hoisted(() => ({
  api: { analyses: vi.fn(), meta: vi.fn(), files: vi.fn(), health: vi.fn(), preview: vi.fn(), previewEstimate: vi.fn(), roots: vi.fn(), dataset: vi.fn() },
}));
vi.mock("@/api/client", async (orig) => ({ ...(await orig<typeof import("@/api/client")>()), api }));

const GB = 1e9;
const pool = { name: "downsample_xy", label: "Pool pixels across", help: "", kind: "integer", default: 1, min: 1, max: 8, step: 1, unit: null, choices: null, choice_labels: null, advanced: true, invert: false };
const QUANT3D = { id: "quant3d", title: "3D network and coverage", summary: "", input: "folder", needs: "", uses_blank: false, previewable: true, tested_metrics: [], manifest_fields: [], preview_fields: ["channel", "downsample_xy"], params: [pool] } as unknown as Analysis;
const STACK = "/data/Tubes/tube 1.tif";
const META: StackMeta = { path: STACK, name: "tube 1.tif", shape: [2, 106, 2748, 3664], dtype: "uint16", voxel_size_um: [2.5, 0.4, 0.4], voxel_size_source: "file", channels: [{ index: 0, name: "DAPI", display_min: 0, display_max: 1 }], warnings: [] };
const LISTING: Listing = { path: "/data/Tubes", parent: "/data", entries: [] };
const OUT: PreviewOut = { id: "p1", seconds: 30, scale: 1, shape: [1, 1, 1], summary: { volume_fraction: 0.2 }, table: [], warnings: [] };
const TOO_BIG: PreviewEstimate = { peak_bytes: 34 * GB, analysis_bytes: 34 * GB, limit_bytes: 24 * GB, seconds: 128, fits: false, downsample_xy: 2, region: [400, 2348, 532, 3132], region_seconds: 60 };

function renderPanel() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <AnalyzePanel />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  api.analyses.mockResolvedValue([QUANT3D]);
  api.meta.mockResolvedValue(META);
  api.files.mockResolvedValue(LISTING);
  api.health.mockResolvedValue({ status: "ok", version: "0.9.1" });
  api.preview.mockResolvedValue(OUT);
  api.roots.mockResolvedValue({ roots: ["/data"], workdir: "/work" });
  api.dataset.mockResolvedValue({ path: "/data/Tubes" });
  useApp.setState({ stackPath: STACK, overlay: null, pendingRun: null });
  useAnalyze.setState({ analysis: null, owner: null, claim: false, chosenFor: {}, values: {}, blanks: {}, fromRun: null });
});
afterEach(() => vi.clearAllMocks());

describe("a stack too large to preview whole", () => {
  it("is previewed on a central region, said so, until the whole stack is asked for", async () => {
    api.previewEstimate.mockResolvedValue(TOO_BIG);
    renderPanel();
    await waitFor(() => expect(api.preview).toHaveBeenCalledTimes(1), { timeout: 2000 });
    expect(api.previewEstimate).toHaveBeenCalledWith("quant3d", STACK, 1);
    expect(api.preview.mock.calls[0]![1]).toMatchObject({ path: STACK, region: [400, 2348, 532, 3132] });
    expect(screen.getByText("Previewing the central 2,600 × 1,948 pixels.")).toBeInTheDocument();
    expect(screen.getByText(/^The whole stack would need about 34 GB of memory, more than the 24 GB this computer allows\. Set Pool pixels across to 2 or more/)).toBeInTheDocument();
    // the run line, beside its button: short, with the whole sentence (the open stack's, "for this stack") its description (r38 app-real R2)
    expect(screen.getByText("34 GB of memory, too big")).toBeInTheDocument();
    expect(screen.getAllByText(/^This stack needs about 34 GB of memory/)[0]).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Preview the whole stack" }));
    await waitFor(() => expect(api.preview).toHaveBeenCalledTimes(2), { timeout: 2000 });
    expect(api.preview.mock.calls[1]![1]).not.toHaveProperty("region");
    expect(screen.getByText("The whole stack may not fit in memory.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Preview the central region" }));
    await waitFor(() => expect(api.preview).toHaveBeenCalledTimes(3), { timeout: 2000 });
    expect(api.preview.mock.calls[2]![1]).toMatchObject({ region: [400, 2348, 532, 3132] });
  });

  it("waits for the estimate before previewing, then previews the whole stack when it fits", async () => {
    let answer: (e: PreviewEstimate) => void = () => undefined;
    api.previewEstimate.mockReturnValue(new Promise<PreviewEstimate>((resolve) => (answer = resolve)));
    renderPanel();
    expect(await screen.findByText("Checking the size of the stack")).toBeInTheDocument();
    expect(api.preview).not.toHaveBeenCalled();
    answer({ ...TOO_BIG, peak_bytes: 2 * GB, analysis_bytes: 2 * GB, fits: true, region: null, region_seconds: null, downsample_xy: 1 });
    await waitFor(() => expect(api.preview).toHaveBeenCalledTimes(1), { timeout: 2000 });
    expect(api.preview.mock.calls[0]![1]).not.toHaveProperty("region");
    expect(screen.queryByText(/Previewing the central/)).toBeNull();
  });
});

describe("the words of an estimate", () => {
  it("say what fits, what does not, and how to pool", () => {
    expect(regionSize([0, 10, 5, 1005])).toBe("1,000 × 10 pixels");
    expect(memoryText({ ...TOO_BIG, fits: true })).toBe("about 34 GB of memory");
    expect(memoryText({ ...TOO_BIG, limit_bytes: null })).toBe("about 34 GB of memory");
    expect(memoryText(TOO_BIG)).toBe("about 34 GB of memory, more than the 24 GB this computer allows");
    expect(poolingText(TOO_BIG, "Pool pixels across")).toBe("Set Pool pixels across to 2 or more to fit, which changes the results.");
    expect(poolingText({ ...TOO_BIG, downsample_xy: null }, "Pool pixels across")).toBe("");
  });
});
