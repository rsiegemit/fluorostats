import { describe, expect, it } from "vitest";
import type { Analysis, AnalysisId } from "@/api/types";
import { catalogEntry } from "@/test/catalog";
import { buildManifest, detectKind, folderGroups, loadManifest, pathOrder, resolveKind } from "./manifest";
import { CONDITION_COLOURS, CONTROL_SERIES, SERIES_COUNT, figureSeriesHex } from "@/lib/color";
import { emptyDraft, reducer } from "./model";
import type { Draft } from "./draft";

// The drivers' accepted keys as the catalog serves them (pinned server-side in
// tests/test_gui_server.py against domains_batch, manifest and viability_batch).
const entry = (id: AnalysisId, manifest_fields: string[], group_fields: string[]): Analysis => ({ ...catalogEntry(id), manifest_fields, group_fields });
const CATALOG: Analysis[] = [
  entry("domains", ["title", "channel", "surface", "downsample_xy", "params", "large_diameter_um", "figures", "output_dir", "groups"], ["name", "color", "background", "stacks"]),
  entry(
    "depth",
    ["title", "signal_label", "channel", "reducer", "n_surface", "surface", "fit_offset", "fit_r2_threshold", "parametric", "auc_windows_um", "output_dir", "groups"],
    ["name", "color", "background", "stacks"],
  ),
  entry("viability", ["title", "live_channel", "dead_channel", "seg", "count_method", "output_dir", "groups"], ["name", "stacks"]),
];
const analysis = (id: string) => CATALOG.find((a) => a.id === id)!;

const COLORS = ["#e69f00", "#56b4e9", "#2fbf8f", "#f0e442", "#4c8fd6", "#e2703a", "#d58bb5", "#a2abb5"];

function draft(): Draft {
  let d = reducer(emptyDraft(), { type: "addCondition", name: "Gelatin" });
  d = reducer(d, { type: "addCondition", name: "Alginate 1%" });
  const [g, a] = d.conditions;
  d = reducer(d, { type: "addStacks", id: g!.id, paths: ["/d/Gelatin/dextran 1.oib", "/d/Gelatin/dextran 2.oib"] });
  d = reducer(d, { type: "addBlank", id: g!.id, path: "/d/Gelatin/control.oib" });
  d = reducer(d, { type: "addStacks", id: a!.id, paths: ["/d/A/dextran 1.oib", "/d/A/dextran 1_2.oib"] });
  d = reducer(d, { type: "setRole", id: a!.id, stackId: d.conditions[1]!.stacks[1]!.id, role: "aux" });
  d = reducer(d, { type: "addBlank", id: a!.id, path: "/d/A/control.oib" });
  d = reducer(d, { type: "addBlank", id: a!.id, path: "/d/A/control 2.oib" });
  return d;
}

const DOMAIN_SETTINGS = {
  channel: 1,
  surface: "detect",
  enrich: 1.5,
  min_diameter_um: 20,
  min_signal_fraction: 0.25,
  n_sigma: 3,
  background_sigma_um: 150,
  split_min_distance_um: 16,
};

describe("buildManifest", () => {
  it("names each condition without spaces around it; its stacks' paths keep the folder's own", () => {
    let d = reducer(emptyDraft(), { type: "addCondition", name: "   leading spaces" });
    d = reducer(d, { type: "addStacks", id: d.conditions[0]!.id, paths: ["/d/   leading spaces/s 1.tif"] });
    const m = buildManifest({ kind: "domains", analysis: analysis("domains"), draft: d, settings: DOMAIN_SETTINGS, title: "T", colors: COLORS });
    expect(m.groups).toEqual([expect.objectContaining({ name: "leading spaces", stacks: [{ label: "s 1", path: "/d/   leading spaces/s 1.tif", role: "primary" }] })]);
  });

  it("writes exactly the domains keys, with hex colours and blanks", () => {
    const m = buildManifest({ kind: "domains", analysis: analysis("domains"), draft: draft(), settings: DOMAIN_SETTINGS, title: "T", colors: COLORS });
    // the driver's own defaults (downsample, large diameter, figures) are left to it, not copied
    expect(Object.keys(m).sort()).toEqual(["channel", "groups", "params", "surface", "title"].sort());
    expect(m).toMatchObject({ title: "T", channel: 1, surface: "detect" });
    expect(m.params).toEqual({ enrich: 1.5, n_sigma: 3, min_signal_fraction: 0.25, min_diameter_um: 20, background_sigma_um: 150, split_min_distance_um: 16 });
    expect(m.groups).toEqual([
      {
        name: "Gelatin",
        color: "#e69f00",
        background: "/d/Gelatin/control.oib",
        stacks: [
          { label: "Gelatin dextran 1", path: "/d/Gelatin/dextran 1.oib", role: "primary" },
          { label: "Gelatin dextran 2", path: "/d/Gelatin/dextran 2.oib", role: "primary" },
        ],
      },
      {
        name: "Alginate 1%",
        color: "#56b4e9",
        background: ["/d/A/control.oib", "/d/A/control 2.oib"],
        stacks: [
          { label: "Alginate 1% dextran 1", path: "/d/A/dextran 1.oib", role: "primary" },
          { label: "Alginate 1% dextran 1_2", path: "/d/A/dextran 1_2.oib", role: "aux" },
        ],
      },
    ]);
  });

  it("writes exactly the depth keys, the AUC windows from the settings", () => {
    const settings = { channel: 0, surface: "first_slice", n_surface: 3, reducer: "mean", auc_windows_um: [[0, 100], [0, 384], "full"] };
    const m = buildManifest({ kind: "depth", analysis: analysis("depth"), draft: draft(), settings, title: "D", colors: COLORS });
    expect(Object.keys(m).sort()).toEqual(["auc_windows_um", "channel", "groups", "n_surface", "reducer", "surface", "title"].sort());
    expect(m.auc_windows_um).toEqual([[0, 100], [0, 384], "full"]);
    // a loaded file's windows become the form's setting
    expect(loadManifest(m, null, "depth", analysis("depth")).settings.auc_windows_um).toEqual([[0, 100], [0, 384], "full"]);
    expect(m.groups[0]!.background).toBe("/d/Gelatin/control.oib");
  });

  it("writes viability without blanks, colours or empty channels, and with roles (an extra field is kept out of the statistics)", () => {
    const m = buildManifest({ kind: "viability", analysis: analysis("viability"), draft: draft(), settings: { live_channel: null, dead_channel: 1, method: "otsu", min_diameter_um: 6.8 }, title: "V", colors: COLORS });
    expect(m).toEqual({
      title: "V",
      dead_channel: 1,
      seg: { method: "otsu", min_diameter_um: 6.8 },
      groups: [
        {
          name: "Gelatin",
          stacks: [
            { label: "Gelatin dextran 1", path: "/d/Gelatin/dextran 1.oib", role: "primary" },
            { label: "Gelatin dextran 2", path: "/d/Gelatin/dextran 2.oib", role: "primary" },
          ],
        },
        {
          name: "Alginate 1%",
          stacks: [
            { label: "Alginate 1% dextran 1", path: "/d/A/dextran 1.oib", role: "primary" },
            { label: "Alginate 1% dextran 1_2", path: "/d/A/dextran 1_2.oib", role: "aux" },
          ],
        },
      ],
    });
  });

  it("keeps settings a loaded file had that the form does not edit", () => {
    const m = buildManifest({
      kind: "domains",
      analysis: analysis("domains"),
      draft: draft(),
      settings: DOMAIN_SETTINGS,
      title: "T",
      colors: COLORS,
      extras: { output_dir: "out", params: { smooth_sigma_um: [5, 7.5, 7.5], enrich: 9 }, channel: 3 },
    });
    expect(m.output_dir).toBe("out");
    expect(m.channel).toBe(1);
    expect((m.params as Record<string, unknown>).smooth_sigma_um).toEqual([5, 7.5, 7.5]);
    expect((m.params as Record<string, unknown>).enrich).toBe(1.5);
  });
});

describe("loadManifest", () => {
  const groups = [{ name: "A", stacks: [{ label: "A 1", path: "/d/A/1.oib" }] }];

  it("detects the analysis of a minimal manifest of each kind from its keys", () => {
    expect(detectKind({ groups, live_channel: 0 }, CATALOG)).toBe("viability");
    expect(detectKind({ groups, dead_channel: 1 }, CATALOG)).toBe("viability");
    expect(detectKind({ groups, seg: {} }, CATALOG)).toBe("viability");
    expect(detectKind({ groups, count_method: "all" }, CATALOG)).toBe("viability");
    expect(detectKind({ groups, params: {} }, CATALOG)).toBe("domains");
    expect(detectKind({ groups, figures: false }, CATALOG)).toBe("domains");
    expect(detectKind({ groups, auc_windows_um: [[0, 100]] }, CATALOG)).toBe("depth");
    expect(detectKind({ groups, channel: 0, surface: "first_slice", n_surface: 3 }, CATALOG)).toBe("depth");
    expect(detectKind({ groups, reducer: "median" }, CATALOG)).toBe("depth");
    expect(detectKind({ groups, parametric: true }, CATALOG)).toBe("depth");
  });

  it("does not guess when the keys do not say", () => {
    expect(detectKind({ groups }, CATALOG)).toBeNull();
    expect(detectKind({ groups, channel: 0 }, CATALOG)).toBeNull();
    // a channel and a surface are read by bright regions and dye penetration alike
    expect(detectKind({ groups, channel: 0, surface: "detect" }, CATALOG)).toBeNull();
    expect(detectKind({ groups, params: {}, seg: {} }, CATALOG)).toBeNull();
  });

  it("asks the server when the keys do not say, and the user when it cannot tell", async () => {
    expect(await resolveKind({ groups, seg: {} }, CATALOG, () => Promise.reject(new Error("unused")))).toEqual({ kind: "viability" });
    const onlyViability = (k: string) => Promise.resolve({ ok: k === "viability" });
    expect(await resolveKind({ groups }, CATALOG, onlyViability)).toEqual({ kind: "viability" });
    const all = () => Promise.resolve({ ok: true });
    expect(await resolveKind({ groups }, CATALOG, all)).toEqual({ choices: ["domains", "depth", "viability"] });
    const twoOk = (k: string) => Promise.resolve({ ok: k !== "viability" });
    expect(await resolveKind({ groups, channel: 0 }, CATALOG, twoOk)).toEqual({ choices: ["domains", "depth"] });
    // the kinds come from the catalog: one it serves as a manifest analysis is asked about too
    const more = [...CATALOG, { ...analysis("depth"), id: "quant3d", input: "manifest", manifest_fields: ["title", "groups", "spacing"] } as Analysis];
    expect(await resolveKind({ groups }, more, all)).toEqual({ choices: ["domains", "depth", "viability", "quant3d"] });
    expect(detectKind({ groups, spacing: 2 }, more)).toBe("quant3d");
    const down = () => Promise.reject(new Error("offline"));
    expect(await resolveKind({ groups }, CATALOG, down)).toEqual({ choices: ["domains", "depth", "viability"] });
  });

  it("round-trips a built manifest back to the same draft and settings", () => {
    const d = draft();
    const m = buildManifest({ kind: "domains", analysis: analysis("domains"), draft: d, settings: DOMAIN_SETTINGS, title: "T", colors: COLORS });
    expect(detectKind(m, CATALOG)).toBe("domains");
    expect(detectKind(buildManifest({ kind: "depth", analysis: analysis("depth"), draft: d, settings: { channel: 0, surface: "detect", auc_windows_um: ["full"] }, title: "T", colors: COLORS }), CATALOG)).toBe("depth");
    const back = loadManifest(m, "/d", "domains", analysis("domains"));
    expect(back.kind).toBe("domains");
    expect(back.title).toBe("T");
    expect(back.settings).toEqual(DOMAIN_SETTINGS);
    const strip = (x: Draft) => x.conditions.map((c) => ({ ...c, id: "", stacks: c.stacks.map((s) => ({ ...s, id: "" })) }));
    expect(strip(back.draft)).toEqual(strip(d));
    const again = buildManifest({ kind: back.kind, analysis: analysis(back.kind), draft: back.draft, settings: back.settings, title: "T", colors: COLORS, extras: back.extras });
    // the folder it was loaded in is the dataset folder it now records (r29 real-data L-n)
    expect(again).toEqual({ ...m, data_folder: "/d" });
  });

  it("keeps custom labels and reads viability settings", () => {
    const back = loadManifest({ live_channel: 0, seg: { method: "li", min_diameter_um: 5 }, groups: [{ name: "Day 1", stacks: [{ label: "first", path: "/a.oib" }] }] }, null, "viability", analysis("viability"));
    expect(back.kind).toBe("viability");
    expect(back.settings).toEqual({ live_channel: 0, method: "li", min_diameter_um: 5 });
    expect(back.draft.conditions[0]!.stacks[0]!.label).toBe("first");
    expect(back.title).toBeNull();
  });
});

describe("the control", () => {
  it("is written as the group's control flag where the driver takes one, and read back", () => {
    const withControl = { ...analysis("domains"), group_fields: ["name", "color", "background", "control", "stacks"] } as Analysis;
    const d0 = draft();
    const d = reducer(d0, { type: "setControl", id: d0.conditions[1]!.id });
    const m = buildManifest({ kind: "domains", analysis: withControl, draft: d, settings: DOMAIN_SETTINGS, title: "T", colors: COLORS });
    expect(m.groups.map((g) => g.control)).toEqual([undefined, true]);
    expect(m.groups[1]!.color).toBe(COLORS[CONTROL_SERIES]);
    // a driver without the field is not sent it
    expect(buildManifest({ kind: "domains", analysis: analysis("domains"), draft: d, settings: DOMAIN_SETTINGS, title: "T", colors: COLORS }).groups[1]!.control).toBeUndefined();
    const back = loadManifest(m, "/d", "domains", analysis("domains"));
    expect(back.draft.control).toBe(back.draft.conditions[1]!.id);
    expect(back.draft.conditions.map((c) => c.color)).toEqual([0, CONTROL_SERIES]);
    expect(loadManifest({ groups: [{ name: "A", stacks: [] }] }, null, "domains", analysis("domains")).draft.control).toBeNull();
  });

  it("writes a colour the user chose as chosen, so the figures draw it, and reads it back into its slot (gen-gui 10)", () => {
    const paper = Array.from({ length: SERIES_COUNT }, (_, i) => `#${String(i).padStart(6, "0")}`);
    let d = reducer(emptyDraft(), { type: "addCondition", name: "WT" });
    d = reducer(d, { type: "addCondition", name: "KO" });
    d = reducer(d, { type: "addStacks", id: d.conditions[0]!.id, paths: ["/d/wt.tif"] });
    d = reducer(d, { type: "addStacks", id: d.conditions[1]!.id, paths: ["/d/ko.tif"] });
    d = reducer(d, { type: "setColor", id: d.conditions[1]!.id, color: 7 });
    const served = { ...analysis("domains"), group_fields: catalogEntry("domains").group_fields };
    const groups = buildManifest({ kind: "domains", analysis: served, draft: d, settings: DOMAIN_SETTINGS, title: "T", colors: paper }).groups;
    expect(groups.map((g) => [g.name, g.color, g.color_chosen])).toEqual([["WT", paper[0], undefined], ["KO", paper[7], true]]);
    // opened again, the chosen palette colour is the condition's own; an unmarked one is no choice
    const hex = figureSeriesHex();
    const back = loadManifest({ groups: [{ name: "WT", color: hex[3], stacks: [] }, { name: "KO", color: hex[7], color_chosen: true, stacks: [] }] }, null, "domains", served);
    expect(back.draft.conditions.map((c) => [c.color, c.colorChosen])).toEqual([[0, undefined], [7, true]]);
  });

  it("past the condition colours, writes every condition but the control in the first colour, as the board draws them", () => {
    const paper = Array.from({ length: SERIES_COUNT }, (_, i) => `#${String(i).padStart(6, "0")}`);
    const many = (n: number, name = (i: number) => `Gel ${String.fromCharCode(65 + i)}`) => {
      let d = emptyDraft();
      for (let i = 0; i < n; i += 1) {
        d = reducer(d, { type: "addCondition", name: name(i) });
        d = reducer(d, { type: "addStacks", id: d.conditions[i]!.id, paths: [`/d/${i}/a.tif`, `/d/${i}/b.tif`] });
      }
      return reducer(d, { type: "setControl", id: d.conditions[0]!.id });
    };
    const colours = (n: number) => buildManifest({ kind: "domains", analysis: analysis("domains"), draft: many(n), settings: DOMAIN_SETTINGS, title: "T", colors: paper }).groups.map((g) => g.color);
    // the control, and as many others as there are colours: each its own
    const few = colours(CONDITION_COLOURS + 1);
    expect(few[0]).toBe(paper[CONTROL_SERIES]);
    expect(new Set(few.slice(1)).size).toBe(CONDITION_COLOURS);
    // one more: the others share the first colour, never cycling
    const more = colours(CONDITION_COLOURS + 2);
    expect(more[0]).toBe(paper[CONTROL_SERIES]);
    expect(new Set(more.slice(1))).toEqual(new Set([paper[0]]));
    // a dose or time series is written along the board's ramp, so the spec gives each condition the board's colour (r13 walk-4 N3)
    const ramp = ["#000000", "#ffffff"];
    const series = buildManifest({ kind: "domains", analysis: analysis("domains"), draft: many(4, (i) => `Day ${i + 1}`), settings: DOMAIN_SETTINGS, title: "T", colors: paper, ramp }).groups.map((g) => g.color);
    expect(series).toEqual([paper[CONTROL_SERIES], "#000000", "#808080", "#ffffff"]);
  });
});

// r41 app-real L3: the app numbered "x.oib" before "x (2).oib", the command line after it: one replicate order for both
describe("a folder run's stacks", () => {
  it("go in the command line's order (sorted paths), whatever order the sheet shows", () => {
    let d = reducer(emptyDraft(), { type: "addCondition", name: "A" });
    d = reducer(d, { type: "addStacks", id: d.conditions[0]!.id, paths: ["/d/A/x.oib", "/d/A/x (2).oib", "/d/A/s2.oib", "/d/A/s10.oib"] });
    expect(folderGroups(d, COLORS)[0]!.stacks.map((s) => s.path.split("/").pop())).toEqual(["s10.oib", "s2.oib", "x (2).oib", "x.oib"]);
    expect(pathOrder("/d/a/z.tif", "/d/a b/a.tif")).toBeLessThan(0); // folder by folder, as Python compares paths
  });
});
