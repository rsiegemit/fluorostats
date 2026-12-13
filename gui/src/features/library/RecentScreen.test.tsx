import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, within } from "@testing-library/react";
import type { Entry, EntryKind, Listing } from "@/api/types";
import { useApp } from "@/app/store";
import { RECENT_KEY } from "@/features/jobs/paletteModel";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { RecentScreen, mosaicCount } from "./RecentScreen";

describe("a Home tile's pictures", () => {
  it("are one filling the tile until four make a mosaic, never a 2 × 2 with an empty quarter", () => {
    expect([0, 1, 2, 3, 4, 7].map(mosaicCount)).toEqual([0, 1, 1, 1, 4, 4]);
  });
});

const { api } = vi.hoisted(() => ({ api: { roots: vi.fn(), files: vi.fn(), jobs: vi.fn(), dataset: vi.fn<(path: string) => Promise<{ path: string }>>(() => Promise.reject(new Error("unknown"))), thumbUrl: vi.fn(() => "/thumb"), pictureUrl: vi.fn(() => "/thumb") } }));
vi.mock("@/api/client", async (orig) => ({ ...(await orig<typeof import("@/api/client")>()), api }));

const entry = (dir: string, name: string, kind: EntryKind = "volume"): Entry => ({ name, path: `${dir}/${name}`, kind, size: 1, modified: 0, format: null, reader_missing: null });
const LISTINGS: Record<string, Listing> = {
  "/data": { path: "/data", parent: null, entries: [entry("/data", "Gels", "folder"), entry("/data", "Tubes", "folder"), entry("/data", "notes.csv", "other")] },
  "/data/Gels": { path: "/data/Gels", parent: "/data", entries: [entry("/data/Gels", "a.oib"), entry("/data/Gels", "b.oib"), entry("/data/Gels", "c.oib")] },
};

const wrap = (ui: React.ReactNode) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter>
        <Routes>
          <Route path="/" element={ui} />
          <Route path="/results" element={<p>Results route</p>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );

beforeEach(() => {
  api.roots.mockResolvedValue({ roots: ["/data"], workdir: "/work" });
  api.jobs.mockResolvedValue([]);
  api.files.mockImplementation((p: string) => Promise.resolve(LISTINGS[p] ?? { path: p, parent: null, entries: [] }));
  useApp.getState().openStack(null);
});
afterEach(() => {
  localStorage.removeItem(RECENT_KEY);
  vi.clearAllMocks();
});

describe("RecentScreen", () => {
  it("lists the folders of stacks opened before, with what they hold, and opens the last one", async () => {
    localStorage.setItem(RECENT_KEY, JSON.stringify(["/data/Gels/b.oib", "/data/Gels/a.oib"]));
    wrap(<RecentScreen onBrowse={() => {}} />);
    expect(screen.getByRole("heading", { name: "Datasets" })).toBeInTheDocument();
    const folders = screen.getByRole("list", { name: "Recent" });
    expect(await within(folders).findByText("data · 3 stacks, 2 opened before")).toBeInTheDocument();
    fireEvent.click(within(folders).getByRole("button", { name: /Gels/ }));
    expect(useApp.getState().stackPath).toBe("/data/Gels/b.oib");

    const stacks = screen.getByRole("list", { name: "Stacks opened recently" });
    fireEvent.click(within(stacks).getByRole("button", { name: /^a data › Gels$/ }));
    expect(useApp.getState().stackPath).toBe("/data/Gels/a.oib");
  });

  it("says a recent folder that moved is missing on its tile, before it is clicked (r13 walk-3 R13-11)", async () => {
    localStorage.setItem(RECENT_KEY, JSON.stringify(["/data/Gone/a.oib"]));
    api.files.mockImplementation((p: string) => (p === "/data/Gone" ? Promise.reject(new Error("/data/Gone does not exist")) : Promise.resolve(LISTINGS[p] ?? { path: p, parent: null, entries: [] })));
    wrap(<RecentScreen onBrowse={() => {}} />);
    const folders = screen.getByRole("list", { name: "Recent" });
    expect(await within(folders).findByText(/Missing: moved or renamed/)).toBeInTheDocument();
  });

  it("on a first launch offers the folders it may read, with what they hold, and the way in", async () => {
    const onBrowse = vi.fn();
    wrap(<RecentScreen onBrowse={onBrowse} />);
    expect(screen.getByRole("heading", { name: "Datasets" })).toBeInTheDocument();
    const roots = await screen.findByRole("list", { name: "Folders FluoroStats may read" });
    expect(await within(roots).findByText("2 folders")).toBeInTheDocument();
    fireEvent.click(within(roots).getByRole("button", { name: /data/ }));
    expect(onBrowse).toHaveBeenLastCalledWith("/data");
    fireEvent.click(screen.getByRole("button", { name: /Open a folder/ }));
    expect(onBrowse).toHaveBeenLastCalledWith(null);
  });

  it("pictures a folder of datasets with the first stacks two folders down, not a lone folder glyph", async () => {
    const deep: Record<string, Listing> = {
      "/lab": { path: "/lab", parent: null, entries: [entry("/lab", "depth", "folder"), entry("/lab", "quant", "folder")] },
      "/lab/depth": { path: "/lab/depth", parent: "/lab", entries: [entry("/lab/depth", "A", "folder"), entry("/lab/depth", "B", "folder")] },
      "/lab/depth/A": { path: "/lab/depth/A", parent: "/lab/depth", entries: [entry("/lab/depth/A", "blank.tif"), entry("/lab/depth/A", "s1.tif"), entry("/lab/depth/A", "s2.tif")] },
    };
    api.roots.mockResolvedValue({ roots: ["/lab"], workdir: "/work" });
    api.files.mockImplementation((p: string) => Promise.resolve(deep[p] ?? { path: p, parent: null, entries: [] }));
    wrap(<RecentScreen onBrowse={() => {}} />);
    await vi.waitFor(() => expect(api.pictureUrl).toHaveBeenCalledWith("/lab/depth/A/s1.tif", expect.any(Number)));
    expect(api.pictureUrl).toHaveBeenCalledWith("/lab/depth/A/s2.tif", expect.any(Number));
    expect(api.pictureUrl).not.toHaveBeenCalledWith("/lab/depth/A/blank.tif", expect.any(Number));
  });

  it("pictures a place of grouped datasets with a stack three folders down", async () => {
    const deep: Record<string, Listing> = {
      "/place": { path: "/place", parent: null, entries: [entry("/place", "dyes", "folder")] },
      "/place/dyes": { path: "/place/dyes", parent: "/place", entries: [entry("/place/dyes", "two dyes", "folder")] },
      "/place/dyes/two dyes": { path: "/place/dyes/two dyes", parent: "/place/dyes", entries: [entry("/place/dyes/two dyes", "X", "folder")] },
      "/place/dyes/two dyes/X": { path: "/place/dyes/two dyes/X", parent: "/place/dyes/two dyes", entries: [entry("/place/dyes/two dyes/X", "x1.tif")] },
    };
    api.roots.mockResolvedValue({ roots: ["/place"], workdir: "/work" });
    api.files.mockImplementation((p: string) => Promise.resolve(deep[p] ?? { path: p, parent: null, entries: [] }));
    wrap(<RecentScreen onBrowse={() => {}} />);
    await vi.waitFor(() => expect(api.pictureUrl).toHaveBeenCalledWith("/place/dyes/two dyes/X/x1.tif", expect.any(Number)));
  });

  it("lists stacks opened in two conditions as their one dataset", async () => {
    localStorage.setItem(RECENT_KEY, JSON.stringify(["/data/Set/A/a1.tif", "/data/Set/B/b1.tif"]));
    api.dataset.mockResolvedValue({ path: "/data/Set" });
    wrap(<RecentScreen onBrowse={() => {}} />);
    const folders = screen.getByRole("list", { name: "Recent" });
    await vi.waitFor(() => expect(within(folders).getAllByRole("button")).toHaveLength(1));
    expect(within(folders).getByRole("button", { name: /^Set/ })).toBeInTheDocument();
  });

  it("lists the dataset a run read, and opens the library there", async () => {
    api.jobs.mockResolvedValue([{ id: "r", kind: "domains", label: "", status: "succeeded", created: 0, started: 0, finished: 1, returncode: 0, output_dir: "/o", total: 3, done: 3, error: null, source: "/data/Gels" }]);
    // the engine names the folder the run read as its own dataset
    api.dataset.mockImplementation((p: string) => Promise.resolve({ path: p.replace(/\/_$/, "") }));
    const onBrowse = vi.fn();
    wrap(<RecentScreen onBrowse={onBrowse} />);
    const folders = await screen.findByRole("list", { name: "Recent" });
    // nothing was opened here: the run's dataset is listed, but not called recent
    expect(screen.getByRole("heading", { name: "Datasets" })).toBeInTheDocument();
    expect(await within(folders).findByText("3 stacks")).toBeInTheDocument();
    fireEvent.click(within(folders).getByRole("button", { name: /Gels/ }));
    expect(onBrowse).toHaveBeenLastCalledWith("/data/Gels");
  });

  it("lists a one-condition run by its dataset, never its condition's folder, and a place once", async () => {
    api.jobs.mockResolvedValue([{ id: "r", kind: "domains", label: "", status: "succeeded", created: 0, started: 0, finished: 1, returncode: 0, output_dir: "/o", total: 3, done: 3, error: null, source: "/data/Gels" }]);
    // the run read its one condition's folder; the engine says the dataset is the folder above it
    api.dataset.mockImplementation(() => Promise.resolve({ path: "/data" }));
    wrap(<RecentScreen onBrowse={() => {}} />);
    const folders = await screen.findByRole("list", { name: "Recent" });
    expect(await within(folders).findByRole("button", { name: /^data/ })).toBeInTheDocument();
    expect(within(folders).queryByRole("button", { name: /^Gels/ })).toBeNull();
    // the place it is in is a Recent card already: not listed again under Locations
    expect(screen.queryByRole("list", { name: /folders/i })).toBeNull();
  });

  it("lists the latest runs, not their side analyses, and opens one in Results", async () => {
    const run = { id: "r", kind: "domains", label: "Gels, bright regions", status: "succeeded", created: 0, started: 0, finished: 1, returncode: 0, output_dir: "/o", total: 3, done: 3, error: null, source: "/data/Gels" };
    const plan = { ...run, id: "p", kind: "power", label: "Plan sample size: Density, A against B", parent: "r", total: null };
    api.jobs.mockResolvedValue([plan, run]);
    wrap(<RecentScreen onBrowse={() => {}} />);
    const runs = await screen.findByRole("list", { name: "Runs" });
    expect(within(runs).getAllByRole("button")).toHaveLength(1);
    fireEvent.click(within(runs).getByRole("button", { name: /Gels, bright regions/ }));
    expect(await screen.findByText("Results route")).toBeInTheDocument();
  });
});
