// A folder analysis's data folder is asked about whenever Experiment is shown (r33 synthetic N46), as a manifest is.
import { renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

const { files } = vi.hoisted(() => ({ files: vi.fn() }));
vi.mock("@/api/client", () => ({ api: { files } }));

import { useFolderMissing } from "./useFolderMissing";

const gone = Object.assign(new Error("404 is not a folder"), { status: 404 });

describe("the data folder of a folder analysis", () => {
  it("is said to be missing when the server cannot find it, naming the folder", async () => {
    files.mockRejectedValueOnce(gone);
    const { result } = renderHook(() => useFolderMissing("/d/moveme", true));
    await waitFor(() => expect(result.current).toBe("moveme cannot be found: it may have been moved or renamed. Open the dataset again to run."));
  });
  it("is said nothing of while it is there, or when the server cannot be asked", async () => {
    files.mockResolvedValueOnce({ entries: [] });
    const there = renderHook(() => useFolderMissing("/d/there", true));
    await waitFor(() => expect(files).toHaveBeenCalledWith("/d/there"));
    expect(there.result.current).toBeNull();
    files.mockRejectedValueOnce(new Error("offline"));
    const offline = renderHook(() => useFolderMissing("/d/offline", true));
    await waitFor(() => expect(files).toHaveBeenCalledWith("/d/offline"));
    expect(offline.result.current).toBeNull();
  });
  it("is asked again when the window is focused, and clears once the folder is back", async () => {
    files.mockRejectedValueOnce(gone).mockResolvedValueOnce({ entries: [] });
    const { result } = renderHook(() => useFolderMissing("/d/back", true));
    await waitFor(() => expect(result.current).toContain("back cannot be found"));
    window.dispatchEvent(new Event("focus"));
    await waitFor(() => expect(result.current).toBeNull());
  });
  it("is not asked for an analysis the server checks as a manifest, or with no folder", () => {
    files.mockClear();
    renderHook(() => useFolderMissing("/d/x", false));
    renderHook(() => useFolderMissing(null, true));
    expect(files).not.toHaveBeenCalled();
  });
});
