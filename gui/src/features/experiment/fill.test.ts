import { describe, expect, it } from "vitest";
import type { Entry, Listing } from "@/api/types";
import { CONTROL_SERIES } from "@/lib/color";
import { conditionsFromFolders, fillSummary, isControlName, suggestExtras } from "./fill";

const ROOT = "/data/Dextran";
const e = (dir: string, name: string, kind: Entry["kind"] = "volume"): Entry => ({
  name,
  path: `${dir}/${name}`,
  kind,
  size: null,
  modified: 0,
  format: null,
  reader_missing: null,
});
const listing = (path: string, names: string[], kind: Entry["kind"] = "volume"): Listing => ({
  path,
  parent: null,
  entries: names.map((n) => e(path, n, kind)),
});
const names = (paths: { path: string }[]) => paths.map((s) => s.path.split("/").pop());

// The real collaborator layout: four conditions, a blank each, extra fields in two.
const folders = ["GelMA", "ALMA 0.5%", "ALMA 1%", "ALMA 1.5%"];
const root: Listing = { path: ROOT, parent: "/data", entries: folders.map((f) => e(ROOT, f, "folder")) };
const subs = [
  listing(`${ROOT}/GelMA`, ["control.oib", "dextran 1.oib", "dextran 2.oib", "dextran 3.oib"]),
  listing(`${ROOT}/ALMA 0.5%`, ["dextran 3.oib", "dextran 1.oib", "control.oib", "dextran 2.oib"]),
  listing(`${ROOT}/ALMA 1%`, ["control.oib", "dextran 1.oib", "dextran 2.oib", "dextran 3 better.oib", "dextran 3.oib"]),
  listing(`${ROOT}/ALMA 1.5%`, ["control.oib", "dextran 1.oib", "dextran 1_2.oib", "dextran 2.oib", "dextran 2_2.oib", "dextran 3.oib"]),
];

describe("suggestExtras", () => {
  it("suggests underscore repeats, numbered fields and second images of a sample", () => {
    const s = suggestExtras(["dextran 1", "dextran 1_2", "dextran 3", "dextran 3 better", "sample field 2", "sample field 1", "x_1"]);
    expect(s.get("dextran 1_2")).toBe("second field of dextran 1?");
    expect(s.get("dextran 3 better")).toBe("another field of dextran 3?");
    expect(s.get("sample field 2")).toMatch(/field 2/);
    expect(s.has("sample field 1")).toBe(false);
    expect(s.has("x_1")).toBe(false);
    expect(s.has("dextran 1")).toBe(false);
    expect(s.has("dextran 3")).toBe(false);
  });
});

describe("conditionsFromFolders", () => {
  const { draft, notes } = conditionsFromFolders(root, subs);

  it("makes one condition per sub-folder in natural order, colours in order", () => {
    expect(draft.conditions.map((c) => c.name)).toEqual(["ALMA 0.5%", "ALMA 1%", "ALMA 1.5%", "GelMA"]);
    expect(draft.conditions.map((c) => c.color)).toEqual([0, 1, 2, 3]);
    expect(draft.folder).toBe(ROOT);
    expect(notes).toEqual([]);
  });

  it("detects the blank and keeps it out of the samples", () => {
    for (const c of draft.conditions) {
      expect(c.blanks).toEqual([`${ROOT}/${c.name}/control.oib`]);
      expect(c.stacks.some((s) => s.path.endsWith("control.oib"))).toBe(false);
    }
  });

  it("sorts samples naturally and only suggests extras (all stay primary)", () => {
    const a15 = draft.conditions[2]!;
    expect(names(a15.stacks)).toEqual(["dextran 1.oib", "dextran 1_2.oib", "dextran 2.oib", "dextran 2_2.oib", "dextran 3.oib"]);
    expect(a15.stacks.every((s) => s.role === "primary")).toBe(true);
    expect(names(a15.stacks.filter((s) => s.suggestion))).toEqual(["dextran 1_2.oib", "dextran 2_2.oib"]);
    expect(names(draft.conditions[1]!.stacks.filter((s) => s.suggestion))).toEqual(["dextran 3 better.oib"]);
    expect(draft.conditions[0]!.stacks.some((s) => s.suggestion)).toBe(false);
  });

  it("shares a top-level blank, skips empty folders and notes loose stacks", () => {
    const r: Listing = {
      path: "/d",
      parent: null,
      entries: [e("/d", "A", "folder"), e("/d", "B", "folder"), e("/d", "Empty", "folder"), e("/d", "blank.tif"), e("/d", "stray.tif"), e("/d", "run1", "run")],
    };
    const out = conditionsFromFolders(r, [listing("/d/A", ["a1.tif"]), listing("/d/B", ["b1.tif", "control.tif"]), { path: "/d/Empty", parent: "/d", entries: [] }]);
    expect(out.draft.conditions.map((c) => [c.name, c.blanks])).toEqual([
      ["A", ["/d/blank.tif"]],
      ["B", ["/d/B/control.tif"]],
    ]);
    expect(out.notes).toEqual(["Empty has no stacks, so it was left out.", "stray.tif beside the condition folders was left out."]);
  });

  it("makes a single condition from a folder of stacks", () => {
    const out = conditionsFromFolders(listing("/d/GelMA", ["dextran 2.tif", "control.tif", "dextran 1.tif"]), []);
    expect(out.draft.conditions).toHaveLength(1);
    expect(out.draft.conditions[0]!.name).toBe("GelMA");
    expect(out.draft.conditions[0]!.stacks.map((s) => s.path)).toEqual(["/d/GelMA/dextran 1.tif", "/d/GelMA/dextran 2.tif"]);
    expect(out.draft.conditions[0]!.blanks).toEqual(["/d/GelMA/control.tif"]);
  });

  it("ignores images and other files as samples", () => {
    const out = conditionsFromFolders({ path: "/d", parent: null, entries: [e("/d", "A", "folder")] }, [
      { path: "/d/A", parent: "/d", entries: [e("/d/A", "a.tif"), e("/d/A", "preview.png", "image"), e("/d/A", "notes.txt", "other")] },
    ]);
    expect(out.draft.conditions[0]!.stacks.map((s) => s.path)).toEqual(["/d/A/a.tif"]);
  });
});

describe("the control from folder names", () => {
  it("is the one condition named as a control, put first and drawn in grey", () => {
    const r: Listing = { path: "/d", parent: null, entries: ["Treated", "Control", "Other"].map((f) => e("/d", f, "folder")) };
    const out = conditionsFromFolders(r, ["Treated", "Control", "Other"].map((f) => listing(`/d/${f}`, ["a.tif"])));
    expect(out.draft.conditions.map((c) => [c.name, c.color])).toEqual([
      ["Control", CONTROL_SERIES],
      ["Other", 0],
      ["Treated", 1],
    ]);
    expect(out.draft.control).toBe(out.draft.conditions[0]!.id);
  });

  it("is not guessed when no folder, or more than one, says so", () => {
    expect(conditionsFromFolders(root, subs).draft.control).toBeNull();
    const two: Listing = { path: "/d", parent: null, entries: ["ctrl A", "Vehicle"].map((f) => e("/d", f, "folder")) };
    expect(conditionsFromFolders(two, ["ctrl A", "Vehicle"].map((f) => listing(`/d/${f}`, ["a.tif"]))).draft.control).toBeNull();
    expect(isControlName("untreated cells")).toBe(true);
    expect(isControlName("Controlled release")).toBe(false);
  });
});

describe("fillSummary", () => {
  it("counts what a fill makes, as it will make it, before it is confirmed", () => {
    expect(fillSummary(conditionsFromFolders(root, subs))).toBe("4 conditions, 15 stacks");
    const one = listing("/data/one", ["a.oib", "b.oib"]);
    expect(fillSummary(conditionsFromFolders(one, []))).toBe("1 condition, 2 stacks");
    expect(fillSummary(conditionsFromFolders(listing("/data/none", ["notes"], "other"), []))).toBe("No stacks here or in its sub-folders");
  });
});
