import { describe, expect, it } from "vitest";
import { buildManifest, detectKind, loadManifest, resolveKind } from "./manifest";
import { type Draft, emptyDraft, reducer } from "./model";

const COLORS = ["#e69f00", "#56b4e9", "#2fbf8f", "#f0e442", "#4c8fd6", "#e2703a", "#d58bb5", "#a2abb5"];

function draft(): Draft {
  let d = reducer(emptyDraft(), { type: "addCondition", name: "GelMA" });
  d = reducer(d, { type: "addCondition", name: "ALMA 1%" });
  const [g, a] = d.conditions;
  d = reducer(d, { type: "addStacks", id: g!.id, paths: ["/d/GelMA/dextran 1.oib", "/d/GelMA/dextran 2.oib"] });
  d = reducer(d, { type: "addBlank", id: g!.id, path: "/d/GelMA/control.oib" });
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
  it("writes exactly the domains keys, with hex colours and blanks", () => {
    const m = buildManifest({ kind: "domains", draft: draft(), settings: DOMAIN_SETTINGS, title: "T", colors: COLORS });
    expect(Object.keys(m).sort()).toEqual(["channel", "downsample_xy", "figures", "groups", "large_diameter_um", "params", "surface", "title"].sort());
    expect(m).toMatchObject({ title: "T", channel: 1, surface: "detect", downsample_xy: 2, large_diameter_um: 50, figures: true });
    expect(m.params).toEqual({ enrich: 1.5, n_sigma: 3, min_signal_fraction: 0.25, min_diameter_um: 20, background_sigma_um: 150, split_min_distance_um: 16 });
    expect(m.groups).toEqual([
      {
        name: "GelMA",
        color: "#e69f00",
        background: "/d/GelMA/control.oib",
        stacks: [
          { label: "GelMA dextran 1", path: "/d/GelMA/dextran 1.oib", role: "primary" },
          { label: "GelMA dextran 2", path: "/d/GelMA/dextran 2.oib", role: "primary" },
        ],
      },
      {
        name: "ALMA 1%",
        color: "#56b4e9",
        background: ["/d/A/control.oib", "/d/A/control 2.oib"],
        stacks: [
          { label: "ALMA 1% dextran 1", path: "/d/A/dextran 1.oib", role: "primary" },
          { label: "ALMA 1% dextran 1_2", path: "/d/A/dextran 1_2.oib", role: "aux" },
        ],
      },
    ]);
  });

  it("writes exactly the depth keys", () => {
    const m = buildManifest({ kind: "depth", draft: draft(), settings: { channel: 0, surface: "first_slice", n_surface: 3, reducer: "mean" }, title: "D", colors: COLORS });
    expect(Object.keys(m).sort()).toEqual(["auc_windows_um", "channel", "groups", "n_surface", "reducer", "signal_label", "surface", "title"].sort());
    expect(m.auc_windows_um).toEqual([[0, 100], [0, 200], "full"]);
    expect(m.signal_label).toBe("Signal");
    expect(m.groups[0]!.background).toBe("/d/GelMA/control.oib");
  });

  it("writes viability without blanks, roles, colours or empty channels", () => {
    const m = buildManifest({ kind: "viability", draft: draft(), settings: { live_channel: null, dead_channel: 1, method: "otsu", min_size: 32 }, title: "V", colors: COLORS });
    expect(m).toEqual({
      title: "V",
      count_method: "all",
      dead_channel: 1,
      seg: { method: "otsu", min_size: 32 },
      groups: [
        {
          name: "GelMA",
          stacks: [
            { label: "GelMA dextran 1", path: "/d/GelMA/dextran 1.oib" },
            { label: "GelMA dextran 2", path: "/d/GelMA/dextran 2.oib" },
          ],
        },
        {
          name: "ALMA 1%",
          stacks: [
            { label: "ALMA 1% dextran 1", path: "/d/A/dextran 1.oib" },
            { label: "ALMA 1% dextran 1_2", path: "/d/A/dextran 1_2.oib" },
          ],
        },
      ],
    });
  });

  it("keeps settings a loaded file had that the form does not edit", () => {
    const m = buildManifest({
      kind: "domains",
      draft: draft(),
      settings: DOMAIN_SETTINGS,
      title: "T",
      colors: COLORS,
      extras: { downsample_xy: 4, params: { smooth_sigma_um: [5, 7.5, 7.5], enrich: 9 }, channel: 3 },
    });
    expect(m.downsample_xy).toBe(4);
    expect(m.channel).toBe(1);
    expect((m.params as Record<string, unknown>).smooth_sigma_um).toEqual([5, 7.5, 7.5]);
    expect((m.params as Record<string, unknown>).enrich).toBe(1.5);
  });
});

describe("loadManifest", () => {
  const groups = [{ name: "A", stacks: [{ label: "A 1", path: "/d/A/1.oib" }] }];

  it("detects the analysis of a minimal manifest of each kind from its keys", () => {
    expect(detectKind({ groups, live_channel: 0 })).toBe("viability");
    expect(detectKind({ groups, dead_channel: 1 })).toBe("viability");
    expect(detectKind({ groups, seg: {} })).toBe("viability");
    expect(detectKind({ groups, count_method: "all" })).toBe("viability");
    expect(detectKind({ groups, params: {} })).toBe("domains");
    expect(detectKind({ groups, figures: false })).toBe("domains");
    expect(detectKind({ groups, channel: 0, surface: "detect" })).toBe("domains");
    expect(detectKind({ groups, auc_windows_um: [[0, 100]] })).toBe("depth");
    expect(detectKind({ groups, channel: 0, surface: "first_slice", n_surface: 3 })).toBe("depth");
    expect(detectKind({ groups, reducer: "median" })).toBe("depth");
    expect(detectKind({ groups, parametric: true })).toBe("depth");
  });

  it("does not guess when the keys do not say", () => {
    expect(detectKind({ groups })).toBeNull();
    expect(detectKind({ groups, channel: 0 })).toBeNull();
    expect(detectKind({ groups, params: {}, seg: {} })).toBeNull();
  });

  it("asks the server when the keys do not say, and the user when it cannot tell", async () => {
    expect(await resolveKind({ groups, seg: {} }, () => Promise.reject(new Error("unused")))).toEqual({ kind: "viability" });
    const onlyViability = (k: string) => Promise.resolve({ ok: k === "viability" });
    expect(await resolveKind({ groups }, onlyViability)).toEqual({ kind: "viability" });
    const all = () => Promise.resolve({ ok: true });
    expect(await resolveKind({ groups }, all)).toEqual({ choices: ["domains", "depth", "viability"] });
    const twoOk = (k: string) => Promise.resolve({ ok: k !== "viability" });
    expect(await resolveKind({ groups, channel: 0 }, twoOk)).toEqual({ choices: ["domains", "depth"] });
    const down = () => Promise.reject(new Error("offline"));
    expect(await resolveKind({ groups }, down)).toEqual({ choices: ["domains", "depth", "viability"] });
  });

  it("round-trips a built manifest back to the same draft and settings", () => {
    const d = draft();
    const m = buildManifest({ kind: "domains", draft: d, settings: DOMAIN_SETTINGS, title: "T", colors: COLORS });
    expect(detectKind(m)).toBe("domains");
    expect(detectKind(buildManifest({ kind: "depth", draft: d, settings: { channel: 0, surface: "detect" }, title: "T", colors: COLORS }))).toBe("depth");
    const back = loadManifest(m, "/d", "domains");
    expect(back.kind).toBe("domains");
    expect(back.title).toBe("T");
    expect(back.settings).toEqual(DOMAIN_SETTINGS);
    const strip = (x: Draft) => x.conditions.map((c) => ({ ...c, id: "", stacks: c.stacks.map((s) => ({ ...s, id: "" })) }));
    expect(strip(back.draft)).toEqual(strip(d));
    const again = buildManifest({ kind: back.kind, draft: back.draft, settings: back.settings, title: "T", colors: COLORS, extras: back.extras });
    expect(again).toEqual(m);
  });

  it("keeps custom labels and reads viability settings", () => {
    const back = loadManifest({ live_channel: 0, seg: { method: "li", min_size: 10 }, groups: [{ name: "Day 1", stacks: [{ label: "first", path: "/a.oib" }] }] }, null, "viability");
    expect(back.kind).toBe("viability");
    expect(back.settings).toEqual({ live_channel: 0, method: "li", min_size: 10 });
    expect(back.draft.conditions[0]!.stacks[0]!.label).toBe("first");
    expect(back.title).toBeNull();
  });
});
