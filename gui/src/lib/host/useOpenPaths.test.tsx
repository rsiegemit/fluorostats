import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import type { Entry, EntryKind, Listing } from "@/api/types";
import { useApp } from "@/app/store";
import { useOpenPaths } from "./openPaths";
import { RECENT_DATASETS_KEY } from "@/lib/recent";

const { api } = vi.hoisted(() => ({ api: { roots: vi.fn(), files: vi.fn(), grantRoots: vi.fn(), stackHeaders: vi.fn().mockResolvedValue([]) } }));
vi.mock("@/api/client", async (orig) => ({ ...(await orig<typeof import("@/api/client")>()), api }));

const entry = (dir: string, name: string, kind: EntryKind = "volume"): Entry => ({ name, path: `${dir}/${name}`, kind, size: 1, modified: 0, format: null, reader_missing: null });
const LISTINGS: Record<string, Listing> = {
  "/data": { path: "/data", parent: null, entries: [entry("/data", "Set A", "folder"), entry("/data", "Set B", "folder"), entry("/data", "Tables", "folder")] },
  "/data/Set A": { path: "/data/Set A", parent: "/data", entries: [entry("/data/Set A", "Control", "folder")] },
  "/data/Set A/Control": { path: "/data/Set A/Control", parent: "/data/Set A", entries: [entry("/data/Set A/Control", "a1.tif")] },
  "/data/Set B": { path: "/data/Set B", parent: "/data", entries: [entry("/data/Set B", "Gel", "folder")] },
  "/data/Set B/Gel": { path: "/data/Set B/Gel", parent: "/data/Set B", entries: [entry("/data/Set B/Gel", "b1.tif"), entry("/data/Set B/Gel", "b2.tif")] },
  "/data/Tables": { path: "/data/Tables", parent: "/data", entries: [entry("/data/Tables", "nuclei.csv", "other")] },
};

const wrapper = ({ children }: { children: React.ReactNode }) => (
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter>{children}</MemoryRouter>
  </QueryClientProvider>
);

beforeEach(() => {
  api.roots.mockResolvedValue({ roots: ["/data"], workdir: "/work" });
  api.files.mockImplementation((p: string) => Promise.resolve(LISTINGS[p] ?? { path: p, parent: null, entries: [] }));
  // Set A is open: its stack, and the folder the library last showed
  useApp.getState().openStack("/data/Set A/Control/a1.tif");
  useApp.getState().setFolderPath("/data/Set A");
});
afterEach(() => {
  localStorage.removeItem(RECENT_DATASETS_KEY);
  vi.clearAllMocks();
});

const open = async (path: string) => {
  const { result } = renderHook(() => useOpenPaths(), { wrapper });
  await act(() => result.current([path]));
};

describe("opening a path the system handed over", () => {
  it("makes an opened dataset folder the one open, not only its first stack", async () => {
    // Regression (r11 R3): File › Open Folder… opened the stack but left the folder open before, so the title,
    // Experiment's dataset and the next launch all named the previous dataset
    await open("/data/Set B");
    expect(useApp.getState().stackPath).toBe("/data/Set B/Gel/b1.tif");
    expect(useApp.getState().folderPath).toBe("/data/Set B");
  });

  it("makes an opened stack's folder the one open", async () => {
    await open("/data/Set B/Gel/b2.tif");
    expect(useApp.getState().stackPath).toBe("/data/Set B/Gel/b2.tif");
    expect(useApp.getState().folderPath).toBe("/data/Set B/Gel");
  });

  it("shows a folder with no stack in the library, and leaves no stack of the dataset before open behind it (r35 desktop-window F2)", async () => {
    await open("/data/Tables");
    expect(useApp.getState().stackPath).toBeNull();
    expect(useApp.getState().folderPath).toBe("/data/Tables");
  });
});

describe("while the system holds the read of an opened folder (r37 desktop-window N1)", () => {
  it("names the folder as being opened until it is open, and leaves nothing named after", async () => {
    let answer: (l: Listing) => void = () => undefined;
    api.files.mockImplementation((p: string) => (p === "/data/Set B" ? new Promise<Listing>((r) => (answer = r)) : Promise.resolve(LISTINGS[p] ?? { path: p, parent: null, entries: [] })));
    const { result } = renderHook(() => useOpenPaths(), { wrapper });
    let done: Promise<void> = Promise.resolve();
    act(() => {
      done = result.current(["/data/Set B"]);
    });
    await waitFor(() => expect(useApp.getState().opening).toBe("/data/Set B"));
    await act(async () => {
      answer(LISTINGS["/data/Set B"]!);
      await done;
    });
    expect(useApp.getState().opening).toBeNull();
    expect(useApp.getState().folderPath).toBe("/data/Set B");
  });

  it("stops naming it when the read fails", async () => {
    api.roots.mockRejectedValue(new Error("down"));
    const { result } = renderHook(() => useOpenPaths(), { wrapper });
    let failed: unknown;
    await act(async () => {
      await result.current(["/data/Set B"]).catch((e: unknown) => (failed = e));
    });
    expect(failed).toEqual(new Error("down"));
    expect(useApp.getState().opening).toBeNull();
  });
});
