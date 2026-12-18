import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { CONTROL_SERIES } from "@/lib/color";
import { LABELS_WHY } from "@/lib/copy";
import { stripGroups } from "../summaryModel";
import { catalogEntry } from "@/test/catalog";
import { blankWarnings, conditionOrder, leftOutOfRecord, chosenColors, controlOf, filesReadOf, parentRunOf, runSettingsFor, stackKey, stackNotes, stackPaths, stackWarnings } from "./runFacts";

describe("what a run's record says it read", () => {
  it("lists a manifest run's stacks or a folder run's files", () => {
    expect(filesReadOf({ files_read: { stacks: ["/d/a.tif", 3] } })).toEqual(["/d/a.tif"]);
    expect(filesReadOf({ files_read: { files: ["/d/A/1.tif", "/d/B/2.tif"] } })).toEqual(["/d/A/1.tif", "/d/B/2.tif"]);
    expect(filesReadOf({ files_read: { table: "/d/t.csv" } })).toEqual([]);
    expect(filesReadOf(null)).toEqual([]);
  });
});

describe("a depth run with no blank (r9 OOD P31)", () => {
  it("says λ is biased high only when some λ fit was accepted", () => {
    const config = { tool: "depth", resolved: { groups: [{ name: "A" }, { name: "B" }] } } as never;
    expect(blankWarnings(config, null, true)[0]!.summary).toBe("No blank: λ is biased high");
    expect(blankWarnings(config, null, false)).toEqual([]);
    expect(blankWarnings(config, { columns: ["lambda_um"], rows: [[42]] }, true)[0]!.summary).toBe("No blank: λ is biased high");
    expect(blankWarnings(config, { columns: ["lambda_um"], rows: [[null], [null]] }, true)[0]!.summary).toBe("No blank subtracted");
  });
});

describe("the settings a run measured a stack with, for Open in Explore", () => {
  it("reads a manifest run's resolved settings and the stack's condition's blanks, the first and all of them", () => {
    const run = {
      path: "/runs/r1/output",
      config: {
        resolved: {
          title: "Gel study — depth",
          surface: "detect",
          channel: 1,
          groups: [
            { name: "A", background: ["/d/A/blank1.tif", "/d/A/blank2.tif"], stacks: [{ label: "A s1", path: "/d/A/s1.tif" }] },
            { name: "B", background: null, stacks: [{ label: "B s1", path: "/d/B/s1.tif" }] },
          ],
        },
      },
    };
    const a = runSettingsFor(catalogEntry("depth"), run, "/d/A/s1.tif");
    expect(a).toEqual({ values: { surface: "detect", channel: 1 }, blank: "/d/A/blank1.tif", blanks: ["/d/A/blank1.tif", "/d/A/blank2.tif"], name: "Gel study — depth" });
    // a condition with no blank is measured with none
    expect(runSettingsFor(catalogEntry("depth"), run, "/d/B/s1.tif").blank).toBeNull();
  });

  it("turns a folder run's inverted switches back, takes no blank, and is named by its folder without a title", () => {
    const run = { path: "/runs/r2/output", config: { tool: "quant3d", channel: 0, no_skeleton: true, threshold_scale: 1.2 } };
    expect(runSettingsFor(catalogEntry("quant3d"), run, "/d/A/s1.tif")).toEqual({ values: { channel: 0, no_skeleton: false, threshold_scale: 1.2 }, blank: undefined, blanks: undefined, name: "output" });
  });

  it("reopens a run's preset with the values it ran with, a changed one included", () => {
    const config = { tool: "quant2d", preset: "dense_nuclei", threshold: "consensus", bg_radius_um: 5, min_size_um2: 16.4 };
    const { values } = runSettingsFor(catalogEntry("quant2d"), { path: "/runs/r3/output", config }, "/d/A/i.tif");
    expect(values).toEqual({ preset: "dense_nuclei", threshold: "consensus", bg_radius_um: 5, min_size_um2: 16.4 });
  });
});

describe("what a run says about the stacks it counted and left out", () => {
  it("names the possible extra fields counted as samples, and the stacks left out", () => {
    expect(stackNotes({ flagged: ["Gel B 1% dextran 3 better", "Gel B 1.5% dextran 1_2"], left_out: ["/d/Gel B 1.5%/dextran 2_2.oib"] })).toEqual([
      "2 samples looked like extra fields but were counted as samples: Gel B 1% dextran 3 better, Gel B 1.5% dextran 1_2.",
      "1 stack was left out: dextran 2_2.oib.",
    ]);
    // a left-out file named like a stack the run kept is told from it by its folder (r33 real-data N-1)
    expect(stackNotes({ left_out: ["/d/Group A/Gel 14D top2.oib", "/d/x/other.oib"] }, "stack", ["/d/Group B/Gel 14D top2.oib", "/d/x/other2.oib"])).toEqual(["2 stacks were left out: Group A/Gel 14D top2.oib, other.oib."]);
    expect(stackNotes({ flagged: ["A a1"], left_out: ["/x/a.tif", "/x/b.tif"] })).toEqual(["1 sample looked like an extra field but was counted as a sample: A a1.", "2 stacks were left out: a.tif, b.tif."]);
    expect(stackWarnings({ flagged: ["A a1", "A a2"], left_out: ["/x/a.tif"] })).toEqual([
      { summary: "2 possible extra fields counted as samples", detail: "A a1, A a2" },
      { summary: "1 stack left out", detail: ["a.tif"], chosen: true },
    ]);
    // a stack that could not be read or measured is a warning with its reason; one left out by choice a plain note (r10 aesthetic 16)
    expect(stackWarnings({ left_out: ["/x/a.tif", "/x/b.tif"], skipped: ["/x/b.tif"] })).toEqual([
      { summary: "1 stack left out", detail: ["a.tif"], chosen: true },
      { summary: "1 file left out (could not be read or measured)", detail: ["b.tif"] },
    ]);
    // a job that recorded why: each stack with its reason, one a line
    const why = { "/x/a.tif": "no live or dead dye", "/x/b.tif": "could not be read: not a TIFF file", "/x/c.tif": "left out by you" };
    expect(stackWarnings({ left_out: ["/x/a.tif", "/x/b.tif", "/x/c.tif"], skipped: ["/x/b.tif"], left_out_why: why })).toEqual([
      { summary: "2 stacks left out", detail: ["a.tif (no live or dead dye)", "c.tif (left out by you)"], chosen: true },
      { summary: "1 file left out (could not be read)", detail: ["Could not be read: not a TIFF file:", "b.tif"] },
    ]);
    // a run opened from its record alone: the stacks are the record's reasons'
    expect(stackWarnings({ left_out_why: { "/x/a.tif": "left out by you" } })).toEqual([{ summary: "1 stack left out", detail: ["Left out by you:", "a.tif"], chosen: true }]);
    // label images are counted as such, their names one a line; a run of single images counts images (r13 walk-4 N7)
    const labels = ["/d/A/labels_0.tif", "/d/A/labels_1.tif", "/d/B/labels_0.tif"];
    expect(stackWarnings({ left_out: labels, left_out_why: Object.fromEntries(labels.map((p) => [p, LABELS_WHY])) })).toEqual([{ summary: "3 label images left out", detail: ["A/labels_0.tif", "labels_1.tif", "B/labels_0.tif"], chosen: true }]);
    expect(stackWarnings({ skipped: ["/d/x.oif"] }, "image")).toEqual([{ summary: "1 file left out (could not be read or measured)", detail: ["x.oif"] }]);
    // reasons shared by some: together, each file with its own
    const mixed = { "/x/a.tif": "left out by you", "/x/b.tif": "no live or dead dye", "/x/c.tif": "left out by you" };
    expect(stackWarnings({ left_out: ["/x/a.tif", "/x/b.tif", "/x/c.tif"], left_out_why: mixed })[0]!.detail).toEqual(["a.tif (left out by you)", "c.tif (left out by you)", "b.tif (no live or dead dye)"]);
    expect(stackWarnings({})).toEqual([]);
    // the header gives each file's own reason: one in no condition was never said unreadable
    const stray = { "/d/loose.tif": "beside the condition folders, so in no condition" };
    expect(stackWarnings({ left_out: ["/d/loose.tif"], skipped: ["/d/loose.tif"], left_out_why: stray })).toEqual([
      { summary: "1 stack left out", detail: ["Beside the condition folders, so in no condition:", "loose.tif"], chosen: true },
    ]);
    const read = { "/x/b.tif": "could not be read: not a TIFF file" };
    expect(stackWarnings({ left_out: ["/x/b.tif"], skipped: ["/x/b.tif"], left_out_why: read })[0]!.summary).toBe("1 file left out (could not be read)");
    const measured = { "/x/s.png": "could not be measured: a single picture, not a z-stack" };
    expect(stackWarnings({ left_out: ["/x/s.png"], skipped: ["/x/s.png"], left_out_why: measured })[0]!.summary).toBe("1 file left out (could not be measured)");
    // files left out because they could not be read or measured are files, never stacks (r14 walk-1 N-3)
    const damaged = { "/x/corrupt.tif": "could not be read: cut short or damaged", "/x/snap.png": "could not be measured: a single picture, not a z-stack" };
    expect(stackWarnings({ left_out: Object.keys(damaged), left_out_why: damaged })[0]!.summary).toBe("2 files left out");
    expect(stackNotes({ left_out: Object.keys(damaged), left_out_why: damaged })).toEqual(["2 files were left out: corrupt.tif, snap.png."]);
    // a run no job ran: its record's reasons and the stacks it could not measure
    expect(leftOutOfRecord({ left_out_why: { "/x/a.tif": "left out by you", "/x/n.tif": 3 }, skipped: ["/x/b.tif", 4] })).toEqual({ left_out_why: { "/x/a.tif": "left out by you" }, skipped: ["/x/b.tif"] });
    expect(leftOutOfRecord(null)).toEqual({ left_out_why: {}, skipped: [] });
    expect(stackNotes({})).toEqual([]);
    // names alone; a name two stacks share keeps its folder
    expect(stackNotes({ left_out: ["/d/A/s1.tif", "/d/B/s1.tif", "/d/B/s2.tif"] })).toEqual(["3 stacks were left out: A/s1.tif, B/s1.tif, s2.tif."]);
    // a picture saved again in another format is another file, never a second "g1/p" (r15 walk G-1)
    expect(stackNotes({ left_out: ["/d/g1/p.jpg", "/d/g1/p.png"] }, "image")).toEqual(["2 images were left out: p.jpg, p.png."]);
  });
});

const stack = (label: string) => ({ label, path: `/d/${label}.tif`, role: "primary" });
const record = (control: Record<string, unknown> = {}) => ({
  resolved: {
    groups: [
      { name: "Gel B 1%", color: "#62b6e8", stacks: [stack("a1")] },
      { name: "Gel A", ...control, stacks: [stack("g1")] },
    ],
  },
});

describe("the run's conditions", () => {
  it("finds the control the run record marks, and none in a folder run", () => {
    expect(controlOf(record({ control: true }))).toBe("Gel A");
    expect(controlOf(record())).toBeNull();
    expect(controlOf({ tool: "quant3d" })).toBeNull();
    expect(controlOf(null)).toBeNull();
    expect(conditionOrder(record())).toEqual(["Gel B 1%", "Gel A"]);
    expect(stackPaths(record()).get(stackKey("Gel A", "g1"))).toBe("/d/g1.tif");
    // one label in two conditions is two stacks (r8 correctness M2): never the other condition's file
    const twice = { resolved: { groups: [{ name: "Cond 1", stacks: [{ label: "s1", path: "/d/1/s1.tif" }] }, { name: "Cond 4", stacks: [{ label: "s1", path: "/d/4/s1.tif" }] }] } };
    expect(stackPaths(twice).size).toBe(2);
    expect(stackPaths(twice).get(stackKey("Cond 1", "s1"))).toBe("/d/1/s1.tif");
  });

  it("keeps a folder run's dose series in its natural order, the base gel first, on every chart", () => {
    const folder = { tool: "quant3d", condition_from: "parent" };
    expect(conditionOrder(folder, ["Gel B 1.5%", "Gel B 0.5%", "Gel A", "Gel B 1%"])).toEqual(["Gel A", "Gel B 0.5%", "Gel B 1%", "Gel B 1.5%"]);
    // not a series: names sorted
    expect(conditionOrder(folder, ["Treated", "Control"])).toEqual(["Control", "Treated"]);
  });

  it("gives the control the grey unless the user recoloured it, in a run written before colours were marked chosen", () => {
    const control = (c: Record<string, unknown>) => chosenColors(record(c))["Gel A"] ?? null;
    expect(control({ control: true })).toBeNull();
    expect(control({ control: true, color: "#c9c4bb" })).toBeNull();
    expect(control({ control: true, color: "#a39e95" })).toBeNull(); // the grey of runs before the palette changed
    expect(control({ control: true, color: "#5e5a54" })).toBeNull(); // a paper grey runs wrote before
    expect(control({ control: true, color: "#464541" })).toBeNull(); // the paper grey runs wrote before figures followed the screen
    expect(control({ control: true, color: "#E3743C" })).toBe("#E3743C");
    expect(control({ color: "#e3743c" })).toBeNull();
    // gen-gui 10: any condition whose colour the user chose (`color_chosen`), a palette colour too, and only that
    expect(chosenColors(record({ color: "#2f9dd2", color_chosen: true }))).toEqual({ "Gel A": "#2f9dd2" });
    expect(control({ control: true, color: "#E3743C", color_chosen: false })).toBeNull();
    const table = { columns: ["group", "stack", "x"], rows: [["Gel A", "g1", 1], ["Gel B 1%", "a1", 2]], truncated: false };
    const groups = stripGroups(table, { groupColumn: "group", labelColumn: "stack" }, "x", ["Gel A", "Gel B 1%"], "Gel A");
    expect(groups.map((g) => g.series)).toEqual([CONTROL_SERIES, 0]);
  });
});

describe("every command started from a run's table", () => {
  it("carries the run's folder, control, condition order, recoloured control and analysis", () => {
    expect(parentRunOf({ path: "/runs/r1", config: { ...record({ control: true, color: "#e3743c" }), tool: "domains" } })).toEqual({
      path: "/runs/r1",
      control: "Gel A",
      order: ["Gel B 1%", "Gel A"],
      chosen: { "Gel A": "#e3743c" },
      tool: "domains",
      leftOut: [],
    });
    expect(parentRunOf({ path: "/runs/r2", config: null })).toEqual({ path: "/runs/r2", control: null, order: [], chosen: {}, tool: null, leftOut: [] });
    // the measures a mixed-unit run left out follow its table into every command's measure picker (r21 N2)
    const mixed = { notes: [{ code: "mixed_units", text: "mixed", left_out: ["total_length_um"] }] };
    expect(parentRunOf({ path: "/runs/r3", config: mixed }).leftOut).toEqual(["total_length_um"]);
    // the data folder it read, where a command's second input is chosen from
    expect(parentRunOf({ path: "/runs/r4", config: { input_dir: "/data/set/cells" } }).read).toBe("/data/set/cells");
  });

  it("takes the run from parentRunOf at every launch, so every figure keeps the run's colours", () => {
    const src = join(process.cwd(), "src");
    const sources = readdirSync(src, { recursive: true, encoding: "utf8" }).filter((f) => f.endsWith(".tsx") && !f.includes(".test."));
    const launches = sources.flatMap((f) => [...readFileSync(join(src, f), "utf8").matchAll(/<CommandDialog\b[^>]*?\brun=\{(.*?)\}\s/gs)].map((m) => `${f}: ${m[1]!.trim()}`));
    expect(launches.length).toBeGreaterThanOrEqual(4);
    expect(launches.filter((l) => !/: (parentRunOf\(.*\)|props\.run)$/.test(l))).toEqual([]);
    // the Tables tab (and its Analyse menu) gets its run from the run itself
    expect(readFileSync(join(src, "features/results/RunView.tsx"), "utf8")).toMatch(/<TablesTab [^>]*run=\{parentRunOf\(run\)\}/);
  });
});
