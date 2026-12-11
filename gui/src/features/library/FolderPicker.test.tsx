import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, within } from "@testing-library/react";
import type { Entry, EntryKind, Listing } from "@/api/types";
import { FolderPicker } from "./FolderPicker";

const { api } = vi.hoisted(() => ({ api: { roots: vi.fn(), files: vi.fn(), formats: vi.fn() } }));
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
    expect(screen.queryByText("Click a results folder to open it.")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Open “stats 1”" }));
    expect(onPick).toHaveBeenCalledWith("/stats 1");
  });
  it("never opens a results folder's picker inside the data the run reads, and says so of a folder there", async () => {
    api.roots.mockResolvedValue({ roots: ["/lab"], workdir: "/work" });
    api.files.mockImplementation((p: string) =>
      Promise.resolve(p === "/lab" ? { path: p, parent: null, entries: [entry(p, "Gel set", "folder"), entry(p, "out", "folder")] } : { path: p, parent: "/lab", entries: [] }),
    );
    // the folder last browsed is the dataset itself (Fill went there): still not where the output picker opens
    sessionStorage.setItem("fluorostats.library.folder", "/lab/Gel set");
    const onPick = vi.fn();
    wrap(<FolderPicker title="Save results in" start="/lab/Gel set" mode={{ kind: "folder", action: "Save in", onPick, data: "/lab/Gel set" }} onCancel={() => {}} />);
    const lab = await screen.findByRole("listbox", { name: "Folders in lab" });
    expect(screen.getByRole("button", { name: "Save in “lab”" })).toHaveClass("primary");
    expect(screen.queryByText(/holds your data/)).toBeNull();
    fireEvent.doubleClick(within(lab).getByRole("option", { name: /Gel set/ }));
    await screen.findByText("No folders inside");
    // inside the data the choice stays possible (the server asks first) but is never the suggested one
    expect(screen.getByRole("note")).toHaveTextContent("“Gel set” holds the data this run reads: FluoroStats asks before writing into it.");
    const save = screen.getByRole("button", { name: "Save in “Gel set”" });
    expect(save).not.toHaveClass("primary");
  });
});
