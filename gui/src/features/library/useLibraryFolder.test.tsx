import { renderHook, waitFor } from "@testing-library/react";
import { useApp } from "@/app/store";
import { useLibraryFolder } from "./useLibraryFolder";

const { roots } = vi.hoisted(() => ({ roots: { data: { roots: ["/data", "/Users/me/Gel study"], workdir: "/work", granted: ["/Users/me/Gel study"] } } }));
vi.mock("@/api/hooks", () => ({
  useRoots: () => roots,
  useFiles: () => ({ data: { entries: [], parent: null } }),
}));

describe("the library's open dataset (r12 walk-2 M4)", () => {
  beforeEach(() => useApp.getState().setFolderPath(null));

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
});
