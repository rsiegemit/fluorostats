import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, within } from "@testing-library/react";
import type { Entry, EntryKind, Listing } from "@/api/types";
import { FolderPicker } from "./FolderPicker";

const { api } = vi.hoisted(() => ({ api: { roots: vi.fn(), files: vi.fn(), formats: vi.fn(), dataFolder: vi.fn(), pictureUrl: vi.fn(() => ""), stackHeaders: vi.fn() } }));
vi.mock("@/api/client", async (orig) => ({ ...(await orig<typeof import("@/api/client")>()), api }));

const entry = (dir: string, name: string, kind: EntryKind): Entry => ({ name, path: `${dir}/${name}`, kind, size: 1, modified: 0, format: null, reader_missing: null });
const LISTINGS: Record<string, Listing> = {
  "/data": { path: "/data", parent: null, entries: [entry("/data", "runs.csv", "other")] },
  "/counts": { path: "/counts", parent: null, entries: [entry("/counts", "manual.csv", "other")] },
};

const wrap = (ui: React.ReactNode) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>);

beforeAll(() => {
  Element.prototype.scrollIntoView = () => {};
});
beforeEach(() => {
  sessionStorage.clear();
  api.files.mockImplementation((p: string) => Promise.resolve(LISTINGS[p] ?? { path: p, parent: null, entries: [] }));
  api.formats.mockResolvedValue([]);
  api.dataFolder.mockResolvedValue({ folder: null, holds: null });
});
afterEach(() => vi.clearAllMocks());

describe("FolderPicker", () => {
  it("goes up from an allowed folder to the list of allowed folders, so a table picker reaches the second", async () => {
    api.roots.mockResolvedValue({ roots: ["/data", "/counts"], workdir: "/work" });
    const onPick = vi.fn();
    wrap(<FolderPicker title="Other table" start="/data" mode={{ kind: "table", onPick }} onCancel={() => {}} />);
    await screen.findByRole("listbox", { name: "Folders and tables in data" });
    fireEvent.click(screen.getByRole("button", { name: "Up one folder" }));
    const roots = await screen.findByRole("listbox", { name: "Folders FluoroStats may read" });
    expect(within(roots).getAllByRole("option").map((o) => o.textContent)).toEqual(["dataFolder", "countsFolder"]);
    fireEvent.click(within(roots).getByRole("option", { name: /counts/ }));
    const counts = await screen.findByRole("listbox", { name: "Folders and tables in counts" });
    fireEvent.click(await within(counts).findByRole("option", { name: /manual\.csv/ }));
    expect(onPick).toHaveBeenCalledWith("/counts/manual.csv");
  });

  it("names the folder its runs are written to for what it is, not by its folder's own name", async () => {
    const work = "/home/x/.local/share/fluorostats/data";
    api.roots.mockResolvedValue({ roots: ["/lab"], workdir: work });
    api.files.mockImplementation((p: string) => Promise.resolve({ path: p, parent: null, entries: p === work ? [entry(work, "Run 1", "run")] : [] }));
    wrap(<FolderPicker title="Open a results folder" mode={{ kind: "run", onPick: () => {} }} onCancel={() => {}} />);
    const roots = await screen.findByRole("listbox", { name: "Folders FluoroStats may read" });
    expect(within(roots).getAllByRole("option")).toHaveLength(2);
    expect(within(roots).queryByRole("option", { name: /^data .*Folder$/ })).toBeNull();
    fireEvent.click(within(roots).getByRole("option", { name: "FluoroStats runs Folder" }));
    expect(await screen.findByRole("listbox", { name: "Folders and results in FluoroStats runs" })).toBeInTheDocument();
  });

  it("keeps up disabled at the only allowed folder", async () => {
    api.roots.mockResolvedValue({ roots: ["/data"], workdir: "/work" });
    wrap(<FolderPicker title="Other table" start="/data" mode={{ kind: "table", onPick: () => {} }} onCancel={() => {}} />);
    await screen.findByRole("listbox", { name: "Folders and tables in data" });
    expect(screen.getByRole("button", { name: "Up one folder" })).toBeDisabled();
  });

  it("opens a results folder from inside it, when it is an allowed folder itself", async () => {
    api.roots.mockResolvedValue({ roots: ["/stats 1"], workdir: "/work" });
    api.files.mockImplementation((p: string) =>
      Promise.resolve(p === "/stats 1" ? { path: p, parent: null, entries: [entry(p, "run_config.json", "other"), entry(p, "pairwise.csv", "other")] } : { path: p, parent: null, entries: [] }),
    );
    const onPick = vi.fn();
    wrap(<FolderPicker title="Open a results folder" mode={{ kind: "run", onPick }} onCancel={() => {}} />);
    const roots = await screen.findByRole("listbox", { name: "Folders FluoroStats may read" });
    fireEvent.click(within(roots).getByRole("option", { name: /stats 1/ }));
    expect(await screen.findByText("This is a results folder")).toBeTruthy();
    expect(screen.queryByText("Open a results folder to choose it.")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Open “stats 1”" }));
    expect(onPick).toHaveBeenCalledWith("/stats 1");
  });
  it("says what a folder of images holds instead of calling it free to use (r13 ood L1)", async () => {
    api.roots.mockResolvedValue({ roots: ["/lab"], workdir: "/work", start: "/lab" });
    const ctrl = "/lab/pngs/Ctrl";
    api.files.mockImplementation((p: string) =>
      Promise.resolve({ path: p, parent: "/lab", entries: p === ctrl ? [entry(p, "a.png", "image"), entry(p, "b.png", "image"), entry(p, "notes.txt", "other")] : [] }),
    );
    api.dataFolder.mockResolvedValue({ folder: ctrl, holds: "2 images" });
    wrap(<FolderPicker title="Save results in" start={ctrl} mode={{ kind: "folder", action: "Save in", onPick: () => {}, data: null }} onCancel={() => {}} />);
    expect(await screen.findByText(/It holds 2 images and 1 other file\.$/)).toBeInTheDocument();
    expect(screen.getByText("No sub-folders")).toBeInTheDocument();
    expect(screen.queryByText(/You can still choose/)).toBeNull();
    expect(await screen.findByRole("note")).toHaveTextContent("“Ctrl” holds 2 images: FluoroStats asks before writing into it.");
  });

  it("never opens where a run is written on a root or inside the data the run reads, and says so of a folder there", async () => {
    api.roots.mockResolvedValue({ roots: ["/lab"], workdir: "/work", start: "/lab" });
    api.files.mockImplementation((p: string) =>
      Promise.resolve(p === "/lab" ? { path: p, parent: null, entries: [entry(p, "Gel set", "folder"), entry(p, "out", "folder")] } : { path: p, parent: "/lab", entries: [] }),
    );
    api.dataFolder.mockImplementation((p: string) => Promise.resolve(p === "/lab" ? { folder: "/lab", holds: "the datasets “Gel set” and “out”" } : { folder: null, holds: null }));
    // the folder last browsed is the dataset itself (Fill went there): still not where the output picker opens
    sessionStorage.setItem("fluorostats.library.folder", "/lab/Gel set");
    const onPick = vi.fn();
    wrap(<FolderPicker title="Save results in" start="/lab/Gel set" mode={{ kind: "folder", action: "Save in", onPick, data: "/lab/Gel set" }} onCancel={() => {}} />);
    // not the one root, a library of datasets: the list of folders to choose from, with nothing chosen yet
    const roots = await screen.findByRole("listbox", { name: "Folders FluoroStats may read" });
    expect(screen.getByRole("button", { name: "Save in this folder" })).toBeDisabled();
    fireEvent.doubleClick(within(roots).getByRole("option", { name: /lab/ }));
    const lab = await screen.findByRole("listbox", { name: "Folders in lab" });
    // a folder the server calls data stays choosable (it asks first), but is never the suggested answer
    expect(await screen.findByRole("note")).toHaveTextContent("“lab” holds the datasets “Gel set” and “out”: FluoroStats asks before writing into it.");
    expect(screen.getByRole("button", { name: "Save in “lab”" })).not.toHaveClass("primary");
    fireEvent.doubleClick(within(lab).getByRole("option", { name: /Gel set/ }));
    await screen.findByText("No sub-folders");
    expect(screen.getByRole("note")).toHaveTextContent("“Gel set” holds the data this run reads: FluoroStats asks before writing into it.");
    const save = screen.getByRole("button", { name: "Save in “Gel set”" });
    expect(save).not.toHaveClass("primary");
    // the warning is the button's description, heard where the choice is made (r13 a11y L7)
    expect(save).toHaveAccessibleDescription("“Gel set” holds the data this run reads: FluoroStats asks before writing into it.");
  });

  it("opens where a run is written at the folder last chosen, which is suggested unless the server calls it data", async () => {
    api.roots.mockResolvedValue({ roots: ["/lab"], workdir: "/work", start: "/lab" });
    api.files.mockResolvedValue({ path: "/lab/results", parent: "/lab", entries: [entry("/lab/results", "run 1", "folder")] });
    const { unmount } = wrap(<FolderPicker title="Save results in" start="/lab/results" mode={{ kind: "folder", action: "Save in", onPick: () => {}, data: null }} onCancel={() => {}} />);
    await screen.findByRole("listbox", { name: "Folders in results" });
    expect(screen.getByRole("button", { name: "Save in “results”" })).toHaveClass("primary");
    expect(screen.queryByRole("note")).toBeNull();
    unmount();
    // inside another dataset: named, with what it holds
    api.dataFolder.mockResolvedValue({ folder: "/lab/Gel set", holds: "the conditions “Ctrl” and “Drug”" });
    wrap(<FolderPicker title="Save results in" start="/lab/results" mode={{ kind: "folder", action: "Save in", onPick: () => {}, data: null }} onCancel={() => {}} />);
    expect(await screen.findByRole("note")).toHaveTextContent("“results” is inside “Gel set”, which holds the conditions “Ctrl” and “Drug”: FluoroStats asks before writing into it.");
    expect(screen.getByRole("button", { name: "Save in “results”" })).not.toHaveClass("primary");
  });

  it("asks the server nothing of a folder chosen for anything but a run's output, and still opens it at the first root", async () => {
    api.roots.mockResolvedValue({ roots: ["/lab"], workdir: "/work", start: "/lab" });
    api.files.mockResolvedValue({ path: "/lab", parent: null, entries: [entry("/lab", "Gel set", "folder")] });
    wrap(<FolderPicker title="Fill from a folder" mode={{ kind: "folder", action: "Fill from", onPick: () => {} }} onCancel={() => {}} />);
    await screen.findByRole("listbox", { name: "Folders in lab" });
    expect(screen.getByRole("button", { name: "Fill from “lab”" })).toHaveClass("primary");
    expect(api.dataFolder).not.toHaveBeenCalled();
  });

  it("starts above a folder that is gone, uses the sub-folder chosen in the list, and says what it reads (r14 walk-3 R13-13, R13-12)", async () => {
    const { ApiError } = await import("@/api/client");
    api.roots.mockResolvedValue({ roots: ["/lab"], workdir: "/work" });
    api.files.mockImplementation((p: string) =>
      p === "/lab/out/Copy A" ? Promise.reject(new ApiError(404, "/lab/out/Copy A does not exist")) : Promise.resolve({ path: p, parent: p === "/lab" ? null : "/lab", entries: p === "/lab/out" ? [entry(p, "Copy A moved", "folder"), entry(p, "Other", "folder")] : [] }),
    );
    const onPick = vi.fn();
    wrap(<FolderPicker title="Where the stacks are now" start="/lab/out/Copy A" mode={{ kind: "folder", onPick, summary: (f) => `Reads the stacks from “${f.split("/").pop()}”.` }} onCancel={() => {}} />);
    const list = await screen.findByRole("listbox", { name: "Folders in out" });
    expect(screen.getByRole("button", { name: "Use “out”" })).toBeEnabled();
    fireEvent.mouseDown(within(list).getByRole("option", { name: /Copy A moved/ }));
    expect(await screen.findByRole("button", { name: "Use “Copy A moved”" })).toBeInTheDocument();
    expect(screen.getByText("Reads the stacks from “Copy A moved”.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Use “Copy A moved”" }));
    expect(onPick).toHaveBeenCalledWith("/lab/out/Copy A moved");
  });

  it("adds a 2D condition's images as images, never as stacks (r15 hardcoded G4)", async () => {
    api.roots.mockResolvedValue({ roots: ["/imgs"], workdir: "/work" });
    api.files.mockImplementation((p: string) => Promise.resolve({ path: p, parent: null, entries: [entry("/imgs", "a.tif", "volume"), entry("/imgs", "b.tif", "volume")] }));
    api.stackHeaders.mockImplementation(async (paths: string[]) => paths.map((path) => ({ path, state: "unknown", reason: "", imaging: null })));
    const onPick = vi.fn();
    wrap(<FolderPicker title="Add images to A" start="/imgs" mode={{ kind: "stacks", onPick, noun: "image" }} onCancel={() => {}} />);
    expect(await screen.findByRole("button", { name: "Choose images" })).toBeDisabled();
    fireEvent.click(await screen.findByRole("button", { name: "Choose all 2" }));
    fireEvent.click(screen.getByRole("button", { name: "Add 2 images" }));
    expect(onPick).toHaveBeenCalledWith(["/imgs/a.tif", "/imgs/b.tif"]);
  });

  it("opens a folder of tables a script wrote (no run record) as its tables, never a dead end (r14 walk-1 M-l)", async () => {
    api.roots.mockResolvedValue({ roots: ["/data"], workdir: "/work" });
    const onPick = vi.fn();
    wrap(<FolderPicker title="Open a results folder" start="/data" mode={{ kind: "run", onPick }} onCancel={() => {}} />);
    fireEvent.click(within(await screen.findByRole("listbox", { name: "Folders FluoroStats may read" })).getByRole("option", { name: /data/ }));
    fireEvent.click(await screen.findByRole("button", { name: "Open its tables" }));
    expect(onPick).toHaveBeenCalledWith("/data");
    expect(screen.getByRole("note")).toHaveTextContent("A script wrote these tables, not a FluoroStats run (no run record)");
  });
});
