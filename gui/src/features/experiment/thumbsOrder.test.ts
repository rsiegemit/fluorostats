// Tile pictures are asked for two at a time; a tile on screen goes before those out of sight, and a picture dropped
// because the page was left is asked for again, never kept as "no picture" (r12 walk-2 L14/L15).
import { beforeEach, describe, expect, it, vi } from "vitest";

const { fetchPicture } = vi.hoisted(() => ({ fetchPicture: vi.fn() }));
vi.mock("@/lib/thumbPicture", () => ({ fetchPicture }));
vi.mock("@/api/client", () => ({ api: { pictureUrl: (p: string) => `pic:${p}` } }));

import { loadThumb, seen } from "./thumbs";

const ok = (src: string) => ({ src, status: 200, headers: new Headers() });

describe("tile pictures", () => {
  beforeEach(() => fetchPicture.mockReset());

  it("are asked for in the order the tiles come into view", async () => {
    fetchPicture.mockImplementation(async (url: unknown) => ok(String(url).slice(-5, -4)));
    const paths = ["/v/a.tif", "/v/b.tif", "/v/c.tif", "/v/d.tif"];
    const loads = paths.map((p) => loadThumb(p));
    // two at once; the last tile comes into view before the third is asked for
    expect(fetchPicture.mock.calls.map((c) => c[0])).toEqual(["pic:/v/a.tif", "pic:/v/b.tif"]);
    seen("/v/d.tif");
    expect(await Promise.all(loads)).toEqual(["a", "b", "c", "d"]);
    expect(fetchPicture.mock.calls.map((c) => c[0])).toEqual(["pic:/v/a.tif", "pic:/v/b.tif", "pic:/v/d.tif", "pic:/v/c.tif"]);
  });

  it("dropped as the page is left are asked for again", async () => {
    fetchPicture.mockRejectedValueOnce(new DOMException("left", "AbortError"));
    expect(await loadThumb("/v/e.tif")).toBeNull();
    fetchPicture.mockResolvedValueOnce(ok("E"));
    expect(await loadThumb("/v/e.tif")).toBe("E");
    // any other failure is kept for the page: not asked for again
    fetchPicture.mockRejectedValueOnce(new TypeError("offline"));
    expect(await loadThumb("/v/f.tif")).toBeNull();
    expect(await loadThumb("/v/f.tif")).toBeNull();
    expect(fetchPicture).toHaveBeenCalledTimes(3);
  });
});
