import { act, renderHook, waitFor } from "@testing-library/react";
import { useApp } from "@/app/store";
import { useLibraryFolder } from "./useLibraryFolder";

const { roots, listed } = vi.hoisted(() => ({
  roots: { data: { roots: ["/data", "/Users/me/Gel study", "/lab/Flat set"], workdir: "/work", granted: ["/Users/me/Gel study"] } },
  listed: { entries: [] as { kind: string; path: string; name: string }[] },
}));
vi.mock("@/api/hooks", () => ({
  useRoots: () => roots,
  useFiles: () => ({ data: { entries: listed.entries, parent: null } }),
}));

describe("the library's open dataset (r12 walk-2 M4)", () => {
  beforeEach(() => {
    useApp.getState().setFolderPath(null);
    listed.entries = [];
  });

  it("counts a folder the user granted as the open dataset, though it is a root", async () => {
    renderHook(() => useLibraryFolder("/Users/me/Gel study"));
    await waitFor(() => expect(useApp.getState().folderPath).toBe("/Users/me/Gel study"));
  });

  it("never counts a bare root as a dataset", async () => {
    useApp.getState().setFolderPath("/somewhere");
    renderHook(() => useLibraryFolder("/data"));
    await waitFor(() => expect(useApp.getState().folderPath).toBeNull());
  });

  it("counts a folder inside a root", async () => {
    renderHook(() => useLibraryFolder("/data/exp"));
    await waitFor(() => expect(useApp.getState().folderPath).toBe("/data/exp"));
  });

  it("counts a root that holds stacks itself, a flat dataset chosen in the library (r13 walk-2 M3)", async () => {
    listed.entries = [{ kind: "volume", path: "/lab/Flat set/A_1.tif", name: "A_1.tif" }];
    renderHook(() => useLibraryFolder("/lab/Flat set"));
    await waitFor(() => expect(useApp.getState().folderPath).toBe("/lab/Flat set"));
  });
});

describe("the library's count of other files", () => {
  it("counts those the filter typed would show, never every one in the folder (r13 desktop L11)", () => {
    listed.entries = [
      { kind: "volume", path: "/data/exp/a.tif", name: "a.tif" },
      { kind: "other", path: "/data/exp/notes.pdf", name: "notes.pdf" },
      { kind: "other", path: "/data/exp/plan.docx", name: "plan.docx" },
    ];
    const { result } = renderHook(() => useLibraryFolder("/data/exp"));
    expect(result.current.otherFiles).toBe(2);
    act(() => result.current.setFilter("notes"));
    expect(result.current.otherFiles).toBe(1);
  });
});
