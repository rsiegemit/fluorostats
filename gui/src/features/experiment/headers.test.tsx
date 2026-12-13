import { renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Imaging, StackHeader } from "@/api/types";

const stackHeaders = vi.fn<(paths: readonly string[]) => Promise<StackHeader[]>>();
vi.mock("@/api/client", () => ({ api: { stackHeaders: (paths: readonly string[]) => stackHeaders(paths) } }));

const { askHeaders, commonChannels, forgetHeaders, useHeaders } = await import("./headers");
const { headerImaging, withHeaders } = await import("./useStackChecks");

const imaging = (z: number): Imaging => ({ shape: [2, z, 64, 64], voxel_um: [2, 0.5, 0.5], calibrated: true, channels: ["A", "B"], constant: null, time_points: 1 });
const read = (path: string, z = 10): StackHeader => ({ path, state: "read", reason: "", imaging: imaging(z) });

afterEach(() => stackHeaders.mockReset());

describe("commonChannels", () => {
  const named = (path: string, channel_labels: string[]): StackHeader => ({ ...read(path), channel_labels });
  const of = (...hs: StackHeader[]) => new Map(hs.map((h) => [h.path, h]));

  it("names the channels most of the dataset's stacks hold, never those of one stack imaged otherwise (r13 walk-3 I-o)", () => {
    const headers = of(named("/d/a", ["Green dye", "Red dye"]), named("/d/b", ["Green dye", "Red dye"]), named("/d/odd", ["Nuclear", "Far red"]));
    expect(commonChannels(headers).map((c) => c.name)).toEqual(["Green dye", "Red dye"]);
    expect(commonChannels(headers).map((c) => c.index)).toEqual([0, 1]);
  });

  it("names none while nothing is read, or when two channel lists are held by as many stacks", () => {
    expect(commonChannels(of())).toEqual([]);
    expect(commonChannels(of(named("/d/a", ["A"]), named("/d/b", ["B"])))).toEqual([]);
    expect(commonChannels(of({ path: "/d/x", state: "unknown", reason: "", imaging: null }))).toEqual([]);
  });
});

describe("stack headers", () => {
  it("answer for a stack before its picture: Run counts it as checked, and how it was imaged is known", () => {
    const headers = new Map([
      ["/d/a.tif", read("/d/a.tif")],
      ["/d/cut.tif", { path: "/d/cut.tif", state: "unreadable", reason: "the file is truncated or damaged", imaging: null } as StackHeader],
      ["/d/b.czi", { path: "/d/b.czi", state: "unknown", reason: "", imaging: null } as StackHeader],
    ]);
    const none = { unreadable: new Map<string, string>(), readable: new Set<string>() };
    const reads = withHeaders(none, headers);
    // the vendor file's header cannot be read without its pixels: its picture answers for it
    expect([...reads.answered].sort()).toEqual(["/d/a.tif", "/d/cut.tif"]);
    expect(reads.unreadable.get("/d/cut.tif")).toBe("the file is truncated or damaged");
    const pictured = { unreadable: new Map([["/d/a.tif", "it cannot be decoded"]]), readable: new Set(["/d/b.czi"]) };
    const later = withHeaders(pictured, headers);
    expect(later.answered.size).toBe(3);
    // a picture that could not be drawn has the last word over a header that read
    expect(later.unreadable.get("/d/a.tif")).toBe("it cannot be decoded");
    expect(withHeaders(none, new Map()).unreadable).toBe(none.unreadable);
  });

  it("give how a stack was imaged until its picture does", () => {
    const drawn = new Map([["/d/a.tif", { ...imaging(10), constant: 0 }]]);
    const merged = headerImaging(drawn, new Map([["/d/a.tif", read("/d/a.tif")], ["/d/b.tif", read("/d/b.tif", 30)]]));
    expect(merged.get("/d/a.tif")!.constant).toBe(0);
    expect(merged.get("/d/b.tif")!.shape[1]).toBe(30);
    expect(headerImaging(drawn, new Map())).toBe(drawn);
  });

  it("are asked for in batches, once each, and again after a recheck; no server leaves them to the pictures", async () => {
    const paths = Array.from({ length: 150 }, (_, i) => `/h/s${i}.tif`);
    stackHeaders.mockImplementation(async (asked) => asked.map((p) => read(p)));
    askHeaders(paths);
    askHeaders(paths);
    expect(stackHeaders.mock.calls.map(([p]) => p.length)).toEqual([64, 64, 22]);
    forgetHeaders(["/h/s0.tif"]);
    askHeaders(paths);
    expect(stackHeaders).toHaveBeenLastCalledWith(["/h/s0.tif"]);
    stackHeaders.mockRejectedValueOnce(new Error("404"));
    const { result } = renderHook(() => useHeaders(["/h/old.tif", "/h/s1.tif"]));
    await waitFor(() => expect(result.current.get("/h/old.tif")?.state).toBe("unknown"));
    expect(result.current.get("/h/s1.tif")?.state).toBe("read");
  });
});
