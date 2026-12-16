// A folder of single pictures (PNG, JPEG, BMP) fills under any analysis: as images for a 2D analysis, said so (r15 hardcoded G2).
import { describe, expect, it, vi } from "vitest";
import type { Entry, Listing } from "@/api/types";

const D = "/d/Pictures";
const e = (dir: string, name: string, kind: Entry["kind"]): Entry => ({ name, path: `${dir}/${name}`, kind, size: null, modified: 0, format: null, reader_missing: null });
const folder = (name: string, ext: string): Listing => ({ path: `${D}/${name}`, parent: D, entries: [1, 2, 3].map((i) => e(`${D}/${name}`, `${name.toLowerCase()}${i}.${ext}`, "image")) });
const files = vi.fn<(path: string) => Promise<Listing>>();
vi.mock("@/api/client", () => ({ api: { files: (p: string) => files(p), table: () => Promise.reject(new Error("no")), meta: () => Promise.reject(new Error("no")) } }));

const { fillFromFolder } = await import("./fillFromFolder");

describe("a folder of single pictures", () => {
  it.each(["png", "jpg", "bmp"])("fills its %s pictures as images when no z-stack is there, and says they are for a 2D analysis", async (ext) => {
    const subs = [folder("Low", ext), folder("High", ext)];
    files.mockImplementation(async (p) => subs.find((l) => l.path === p) ?? { path: D, parent: null, entries: subs.map((l) => ({ ...e(D, l.path.split("/").pop()!, "folder") })) });
    const out = await fillFromFolder(D);
    expect(out.pictures).toBe(true);
    expect(out.draft.conditions.map((c) => [c.name, c.stacks.length])).toEqual([
      ["High", 3],
      ["Low", 3],
    ]);
    // asked for pictures, the fill is the same and needs no word of it
    expect((await fillFromFolder(D, "auto", true, true)).pictures).toBeUndefined();
  });

  it("is not filled with pictures when the folder holds z-stacks", async () => {
    const stacks: Listing = { path: `${D}/A`, parent: D, entries: [e(`${D}/A`, "s1.tif", "volume"), e(`${D}/A`, "p.png", "image")] };
    files.mockImplementation(async (p) => (p === stacks.path ? stacks : { path: D, parent: null, entries: [e(D, "A", "folder")] }));
    const out = await fillFromFolder(D);
    expect(out.pictures).toBeUndefined();
    expect(out.draft.conditions.flatMap((c) => c.stacks.map((s) => s.path))).toEqual([`${D}/A/s1.tif`]);
  });

  it("stays empty when the folder holds neither", async () => {
    files.mockResolvedValue({ path: D, parent: null, entries: [e(D, "notes.txt", "other")] });
    const out = await fillFromFolder(D);
    expect(out.pictures).toBeUndefined();
    expect(out.draft.conditions).toEqual([]);
  });
});
