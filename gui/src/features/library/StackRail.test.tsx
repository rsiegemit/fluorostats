import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import type { Entry, EntryKind, Listing } from "@/api/types";
import { useApp } from "@/app/store";
import { LibrarySheet } from "./LibrarySheet";
import { StackRail, breakable } from "./StackRail";

describe("the rail's folder name", () => {
  it("may wrap after its own parts, never only inside a word", () => {
    expect(breakable("_immuno_14D")).toBe("_​immuno_​14D");
    expect(breakable("Gel A day-1.v2")).toBe("Gel A day-​1.​v2");
    expect(breakable("plain name")).toBe("plain name");
  });
});

const { api } = vi.hoisted(() => ({ api: { roots: vi.fn(), files: vi.fn(), formats: vi.fn(), stackHeaders: vi.fn(() => Promise.resolve([])), thumbUrl: (p: string) => `mip:${p}`, pictureUrl: (p: string) => `mip:${p}` } }));
vi.mock("@/api/client", async (orig) => ({ ...(await orig<typeof import("@/api/client")>()), api }));

const entry = (dir: string, name: string, kind: EntryKind = "volume"): Entry => ({ name, path: `${dir}/${name}`, kind, size: 1, modified: 0, format: null, reader_missing: null });
const Agar = "/data/Exp/Agar 1.5%";
const LISTINGS: Record<string, Listing> = {
  [Agar]: { path: Agar, parent: "/data/Exp", entries: ["dextran 1_2.oib", "control.oib", "dextran 1.oib", "dextran 2.oib"].map((n) => entry(Agar, n)) },
  "/data/Exp": { path: "/data/Exp", parent: "/data", entries: [entry("/data/Exp", "Agar 1.5%", "folder"), entry("/data/Exp", "Glass", "folder")] },
  "/data/Exp/Glass": { path: "/data/Exp/Glass", parent: "/data/Exp", entries: [entry("/data/Exp/Glass", "g1.oib")] },
  "/data": { path: "/data", parent: null, entries: [entry("/data", "Exp", "folder")] },
};

const wrap = (ui: React.ReactNode) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>{ui}</MemoryRouter>
    </QueryClientProvider>,
  );

// jsdom lays nothing out, so it has no scrolling into view (the file list keeps its cursor in view)
beforeAll(() => {
  Element.prototype.scrollIntoView = () => {};
});

beforeEach(() => {
  api.roots.mockResolvedValue({ roots: ["/data"], workdir: "/work" });
  api.files.mockImplementation((p: string) => Promise.resolve(LISTINGS[p] ?? { path: p, parent: null, entries: [] }));
  api.formats.mockResolvedValue([]);
  useApp.getState().openStack(`${Agar}/dextran 1.oib`);
});
afterEach(() => vi.clearAllMocks());

describe("a rail tile before its picture comes", () => {
  it("shows the skeleton even while its picture is not asked for yet, never a dark square", async () => {
    // tiles not scrolled into view yet: their pictures wait to be seen
    vi.stubGlobal("IntersectionObserver", class { observe() {} disconnect() {} });
    const dir = "/data/Unseen";
    LISTINGS[dir] = { path: dir, parent: "/data", entries: [entry(dir, "never seen 1.oib"), entry(dir, "never seen 2.oib")] };
    useApp.getState().openStack(`${dir}/never seen 1.oib`);
    wrap(<StackRail onLibrary={() => {}} />);
    const list = await screen.findByRole("list", { name: "Stacks in Unseen" });
    await waitFor(() => expect(within(list).getAllByRole("button")).toHaveLength(2));
    expect(list.querySelectorAll("[data-loading]")).toHaveLength(2);
    vi.unstubAllGlobals();
  });
});

describe("StackRail", () => {
  it("lists the folder's samples by their short names, the blanks after them under their own heading, and marks the open one", async () => {
    wrap(<StackRail onLibrary={() => {}} />);
    const list = await screen.findByRole("list", { name: "Stacks in Agar 1.5%" });
    await waitFor(() => expect(within(list).getAllByRole("button").map((b) => b.getAttribute("aria-label"))).toEqual(["dextran 1", "dextran 1_2", "dextran 2"]));
    // a name of two short lines is shown whole (a break allowed after its "_"), never cut to "dextra…1_2"
    expect(within(list).getByRole("button", { name: "dextran 1_2" })).toHaveTextContent(/^dextran 1_\u200b2$/);
    expect(within(list).getByRole("button", { current: true })).toHaveTextContent("dextran 1");
    const blanks = screen.getByRole("list", { name: "Blanks in Agar 1.5%" });
    expect(within(blanks).getAllByRole("button").map((b) => b.getAttribute("aria-label"))).toEqual(["control"]);
  });

  it("cuts long names that share their start so each keeps the end that tells it apart", async () => {
    const dir = "/data/Long";
    const names = ["Hydrogel permeability day 3 region left 1.oib", "Hydrogel permeability day 3 region left 2.oib"];
    LISTINGS[dir] = { path: dir, parent: "/data", entries: names.map((n) => entry(dir, n)) };
    useApp.getState().openStack(`${dir}/${names[0]}`);
    wrap(<StackRail onLibrary={() => {}} />);
    const list = await screen.findByRole("list", { name: "Stacks in Long" });
    await waitFor(() => expect(within(list).getAllByRole("button")).toHaveLength(2));
    const shown = within(list).getAllByRole("button").map((b) => b.textContent ?? "");
    expect(new Set(shown).size).toBe(2);
    expect(shown[0]).toMatch(/1$/);
    expect(shown[1]).toMatch(/2$/);
    delete LISTINGS[dir];
  });

  it("opens a stack on a click, and the next or previous one with K and J", async () => {
    wrap(
      <aside data-single-keys>
        <StackRail onLibrary={() => {}} />
      </aside>,
    );
    const list = await screen.findByRole("list", { name: "Stacks in Agar 1.5%" });
    const two = await within(list).findByRole("button", { name: "dextran 2" });
    fireEvent.click(two);
    expect(useApp.getState().stackPath).toBe(`${Agar}/dextran 2.oib`);
    fireEvent.keyDown(document.body, { key: "j" }); // outside the rail and the viewer: not theirs
    expect(useApp.getState().stackPath).toBe(`${Agar}/dextran 2.oib`);
    fireEvent.keyDown(two, { key: "j" });
    expect(useApp.getState().stackPath).toBe(`${Agar}/dextran 1_2.oib`);
    fireEvent.keyDown(two, { key: "k" });
    expect(useApp.getState().stackPath).toBe(`${Agar}/dextran 2.oib`);
    fireEvent.keyDown(two, { key: "k" }); // the blanks follow the samples
    expect(useApp.getState().stackPath).toBe(`${Agar}/control.oib`);
    fireEvent.keyDown(two, { key: "k" }); // the last: nothing after it
    expect(useApp.getState().stackPath).toBe(`${Agar}/control.oib`);
  });

  it("is one Tab stop, on the open stack, and ↑ ↓ Home End move among its tiles (jsdom lays nothing out, so each tile is on its own row in order)", async () => {
    wrap(<StackRail onLibrary={() => {}} />);
    const list = await screen.findByRole("list", { name: "Stacks in Agar 1.5%" });
    await waitFor(() => expect(within(list).getAllByRole("button")).toHaveLength(3));
    const [a, b] = within(list).getAllByRole("button");
    // the blank is the last tile, under its own heading: the arrows pass from the samples to it
    const c = screen.getByRole("button", { name: "control" });
    // the open stack ("dextran 1") is the one Tab takes; the others are reached by the arrows
    expect([a, b, c].map((t) => t!.getAttribute("tabindex"))).toEqual(["0", "-1", "-1"]);
    a!.focus();
    fireEvent.keyDown(a!, { key: "ArrowDown" });
    expect(document.activeElement).toBe(a); // no layout: every tile has the same top, so none is below another
    fireEvent.keyDown(a!, { key: "End" });
    expect(document.activeElement).toBe(c);
    expect(c!.getAttribute("tabindex")).toBe("0");
    expect(a!.getAttribute("tabindex")).toBe("-1");
    fireEvent.keyDown(c!, { key: "Home" });
    expect(document.activeElement).toBe(a);
  });

  it("shows another condition's stacks in place, and opens the library from Library", async () => {
    const onLibrary = vi.fn();
    wrap(<StackRail onLibrary={onLibrary} />);
    // the folders beside the dataset wait behind one closed line, counted: never a long list of unrelated folders
    const others = (await screen.findByText("Other folders (1)")).closest("details")!;
    expect(others).not.toHaveAttribute("open");
    fireEvent.click(screen.getByText("Other folders (1)"));
    fireEvent.click(await screen.findByRole("button", { name: "Glass" }));
    const list = await screen.findByRole("list", { name: "Stacks in Glass" });
    expect(await within(list).findByRole("button", { name: "g1" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Library" }));
    expect(onLibrary).toHaveBeenCalled();
  });
});

describe("LibrarySheet", () => {
  it("opens on its folder and goes away on Escape", async () => {
    const onClose = vi.fn();
    wrap(<LibrarySheet start={Agar} onClose={onClose} />);
    const sheet = screen.getByRole("dialog", { name: "Library" });
    expect(await within(sheet).findByRole("listbox", { name: "Files in Agar 1.5%" })).toBeInTheDocument();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  // arrow keys did nothing and nothing showed focus: the sheet opened with the focus on its own container
  it("opens with the focus on its filter, and Escape clears a filter before it puts the sheet away", async () => {
    const onClose = vi.fn();
    wrap(<LibrarySheet start={Agar} onClose={onClose} />);
    const filter = await screen.findByRole("textbox", { name: "Filter this folder" });
    expect(filter).toHaveFocus();
    expect(screen.getByRole("dialog", { name: "Library" })).not.toHaveFocus();
    fireEvent.change(filter, { target: { value: "control" } });
    fireEvent.keyDown(filter, { key: "Escape" });
    expect(filter).toHaveValue("");
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.keyDown(filter, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("names the folder in view in its path when the head is the allowed-folder picker", async () => {
    api.roots.mockResolvedValue({ roots: ["/data", "/other"], workdir: "/work" });
    wrap(<LibrarySheet start={Agar} onClose={() => {}} />);
    const path = await screen.findByRole("navigation", { name: "Folder path" });
    await waitFor(() => expect(within(path).getByText("Agar 1.5%")).toHaveAttribute("aria-current", "location"));
    expect(within(path).getByText("Agar 1.5%")).toHaveAttribute("title", "Agar 1.5%"); // whole on hover when cut
    expect(within(path).getByRole("button", { name: "Exp" })).toBeInTheDocument();
  });

  it("says what a folder of tables is for", async () => {
    const dir = "/data/Tables";
    LISTINGS[dir] = { path: dir, parent: "/data", entries: [entry(dir, "counts.csv", "other"), entry(dir, "samples.csv", "other")] };
    wrap(<LibrarySheet start={dir} onClose={() => {}} />);
    expect(await screen.findByText(/^This folder holds tables: choose one to compare conditions, plan sample size or make a figure/)).toBeInTheDocument();
  });

  it("goes away once a stack is opened from it", async () => {
    const onClose = vi.fn();
    wrap(<LibrarySheet start={Agar} onClose={onClose} />);
    const list = await screen.findByRole("listbox", { name: "Files in Agar 1.5%" });
    fireEvent.click(await within(list).findByText("dextran 2.oib"));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(useApp.getState().stackPath).toBe(`${Agar}/dextran 2.oib`);
  });
});

// a tile is always named, by its stem or, where the file is only an extension, by its whole name
describe("a rail tile's name", () => {
  it("is never empty, whatever the file is called", async () => {
    const dir = "/data/Odd";
    LISTINGS[dir] = { path: dir, parent: "/data", entries: [entry(dir, ".tif"), entry(dir, "plain.tif")] };
    useApp.getState().openStack(`${dir}/plain.tif`);
    wrap(<StackRail onLibrary={() => {}} />);
    const list = await screen.findByRole("list", { name: "Stacks in Odd" });
    await waitFor(() => expect(within(list).getAllByRole("button")).toHaveLength(2));
    expect(within(list).getAllByRole("button").map((b) => b.getAttribute("aria-label"))).toEqual([".tif", "plain"]);
  });
});

// a screen reader reads a group's description: the folder's name and its place, never the home folder's path
describe("the rail's folder name", () => {
  it("carries the folder cut in the middle as its description, not the whole path", async () => {
    wrap(<StackRail onLibrary={() => {}} />);
    const list = await screen.findByRole("list", { name: "Stacks in Agar 1.5%" });
    const folder = list.parentElement!.querySelector("p[title]") as HTMLElement;
    expect(folder.getAttribute("title")).toBe("/data/…/Agar 1.5%");
    expect(folder.getAttribute("title")).not.toContain("/Exp/");
  });
});
