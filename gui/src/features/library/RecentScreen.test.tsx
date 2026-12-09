import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, within } from "@testing-library/react";
import type { Entry, EntryKind, Listing } from "@/api/types";
import { useApp } from "@/app/store";
import { RECENT_KEY } from "@/features/jobs/paletteModel";
import { RecentScreen } from "./RecentScreen";

const { api } = vi.hoisted(() => ({ api: { roots: vi.fn(), files: vi.fn() } }));
vi.mock("@/api/client", async (orig) => ({ ...(await orig<typeof import("@/api/client")>()), api }));

const entry = (dir: string, name: string, kind: EntryKind = "volume"): Entry => ({ name, path: `${dir}/${name}`, kind, size: 1, modified: 0, format: null, reader_missing: null });
const LISTINGS: Record<string, Listing> = {
  "/data": { path: "/data", parent: null, entries: [entry("/data", "Gels", "folder"), entry("/data", "Tubes", "folder"), entry("/data", "notes.csv", "other")] },
  "/data/Gels": { path: "/data/Gels", parent: "/data", entries: [entry("/data/Gels", "a.oib"), entry("/data/Gels", "b.oib"), entry("/data/Gels", "c.oib")] },
};

const wrap = (ui: React.ReactNode) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>);

beforeEach(() => {
  api.roots.mockResolvedValue({ roots: ["/data"], workdir: "/work" });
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
    expect(screen.getByRole("heading", { name: "Recent" })).toBeInTheDocument();
    const folders = screen.getByRole("list", { name: "Folders" });
    expect(await within(folders).findByText("3 stacks, 2 opened before.")).toBeInTheDocument();
    fireEvent.click(within(folders).getByRole("button", { name: /Gels/ }));
    expect(useApp.getState().stackPath).toBe("/data/Gels/b.oib");

    const stacks = screen.getByRole("list", { name: "Stacks opened recently" });
    fireEvent.click(within(stacks).getByRole("button", { name: /^a Gels$/ }));
    expect(useApp.getState().stackPath).toBe("/data/Gels/a.oib");
  });

  it("on a first launch shows the allowed folder's own folders, never an empty page", async () => {
    const onBrowse = vi.fn();
    wrap(<RecentScreen onBrowse={onBrowse} />);
    expect(await screen.findByRole("heading", { name: "data" })).toBeInTheDocument();
    const folders = screen.getByRole("list", { name: "Folders" });
    expect(await within(folders).findByRole("button", { name: /Tubes/ })).toBeInTheDocument();
    expect(screen.queryByRole("list", { name: "Stacks opened recently" })).not.toBeInTheDocument();
    fireEvent.click(within(folders).getByRole("button", { name: /Gels/ }));
    expect(onBrowse).toHaveBeenLastCalledWith("/data/Gels");
    fireEvent.click(screen.getByRole("button", { name: /Open a folder/ }));
    expect(onBrowse).toHaveBeenLastCalledWith(null);
  });
});
