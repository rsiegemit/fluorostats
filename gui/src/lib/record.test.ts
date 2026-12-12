import type { Analysis, Param } from "@/api/types";
import { methodsParagraph } from "./analyses";
import { NO_TESTS, testedOf } from "./methods";
import { CATALOG } from "@/test/catalog";
import labelled from "@/test/catalogLabels.json";
import { RECORD_LABELS, describeSetting, namesMissed, readRecord, recordParams, settingLabel, settingValue, withChosenChannels } from "./record";

describe("a channel the run chose itself, in the Record's settings", () => {
  const settings = [
    { key: "live_channel", label: "Live channel", value: "Chosen automatically" },
    { key: "dead_channel", label: "Dead channel", value: "Chosen automatically" },
    { key: "count_method", label: "Counting method", value: "Separate objects" },
  ];

  it("names the channel each stack's table says it used, and how it was chosen", () => {
    const shown = withChosenChannels(settings, { live: ["Alexa Fluor 488"], dead: ["PI"] }, []);
    expect(shown[0]!.value).toBe("Alexa Fluor 488 (chosen by its name)");
    expect(shown[1]!.value).toBe("PI (chosen by its name)");
    expect(shown[2]).toBe(settings[2]);
    const byPlace = withChosenChannels(settings, { live: ["C1"], dead: ["C2"] }, [{ stack: "a", kept: true, roles: ["live"] }]);
    expect(byPlace[0]!.value).toBe("C1 (taken by position in 1 stack)");
    expect(byPlace[1]!.value).toBe("C2 (chosen by its name)");
  });

  it("says a smoothing, background or split step set to 0 is off, never 0 µm or 0 px", () => {
    expect(settingValue("sigma", 0)).toBe("Off");
    expect(settingValue("bg_radius", 0)).toBe("Off");
    expect(settingValue("split_min_distance_um", 0)).toBe("Off");
    const params = new Map([["split_min_distance_um", { name: "split_min_distance_um", label: "Split distance", kind: "number", unit: "µm" } as Param]]);
    expect(describeSetting("split_min_distance_um", 0, params).value).toBe("Off");
    expect(describeSetting("split_min_distance_um", 4, params).value).toBe("4 µm");
    expect(settingValue("min_diameter_um", 0)).toBe("0 µm");
  });

  it("names a scoring run's settings in words: its segmentation, no comparison as None, and no empty unmatched lists", () => {
    const config = { tool: "validate", status: "complete", pred: "/runs/a/output", truth: "/d/truth.tif", iou: 0.5, against: null, unmatched: { pred: [], truth: [] } };
    const r = readRecord(config, LABELLED as unknown as Analysis[])!;
    const shown = new Map(r.settings.map((s) => [s.label, s.value]));
    expect(shown.get("Segmentation")).toBe("/runs/a/output");
    expect(shown.get("Compare with another segmentation")).toBe("None");
    expect([...shown.keys()].some((k) => /unmatched|^Pred/i.test(k))).toBe(false);
  });

  it("says a second channel left empty is off, never chosen automatically", () => {
    const params = new Map([["associate_channel", { name: "associate_channel", label: "Distance to a second channel", kind: "channel" } as Param]]);
    expect(describeSetting("associate_channel", null, params).value).toBe("Off");
    expect(describeSetting("associate_channel", null).value).toBe("Off");
    expect(describeSetting("associate_channel", 1, params, ["DAPI", "CD31"]).value).toBe("CD31");
  });

  it("lists each name the stacks used, and keeps the setting when the table was not read", () => {
    expect(withChosenChannels(settings, { live: ["Calcein", "Alexa Fluor 488"], dead: [] }, [])[0]!.value).toBe("Calcein, Alexa Fluor 488 (chosen by their names)");
    expect(withChosenChannels(settings, null, [])).toBe(settings);
  });
});

/** Every analysis and command with its settings' labels, as the server serves them (pinned by tests/test_gui_server.py). */
const LABELLED = labelled as unknown as { id: string; title: string; params: Param[] }[];

describe("one name for each setting: the catalog's", () => {
  const named = LABELLED.flatMap((a) => a.params.map((p) => ({ tool: a.id, p })));

  it("keeps no second name for any setting a catalog names", () => {
    const relabelled = named.filter(({ p }) => Object.hasOwn(RECORD_LABELS, p.name)).map(({ p }) => p.name);
    expect(relabelled).toEqual([]);
  });

  it("labels every recorded setting as its form does, and keeps each switch's sense", () => {
    for (const { tool, p } of named) {
      const params = recordParams(tool, LABELLED);
      const on = describeSetting(p.name, true, params);
      expect(on.label, `${tool}.${p.name}`).toBe(p.label);
      // a switch recorded as its CLI flag (no_overlays) reads as the form's question (Save overlay images)
      if (p.kind === "boolean") expect(on.value, `${tool}.${p.name}`).toBe(p.invert ? "Off" : "On");
    }
  });

  it("says a driver's recorded choice in the catalog's words, and never repeats a setting the catalog already shows", () => {
    const params = new Map([
      ["method", { name: "method", label: "Threshold method", kind: "choice", choice_labels: { otsu: "Otsu (most stacks)" } }],
      ["prune", { name: "prune", label: "Prune short spurs", kind: "boolean" }],
      ["channel", { name: "channel", label: "Channel to measure", kind: "channel" }],
    ] as unknown as [string, Param][]);
    expect(describeSetting("count_seg_method", "otsu", params)).toEqual({ key: "count_seg_method", label: "Counting threshold", value: "Otsu" });
    const r = readRecord({ tool: "x", prune: true, pruning: true, channel: 1, ch_override: 1, count_seg_method: "otsu" }, [{ id: "x", title: "X", params: [...params.values()] }] as never)!;
    expect(r.settings.map((s) => s.label)).toEqual(["Prune short spurs", "Channel to measure", "Counting threshold"]);
    // without the catalog's setting, the driver's own key is still said
    expect(readRecord({ tool: "y", pruning: true }, [])!.settings.map((s) => s.label)).toEqual(["Pruning"]);
  });

  it("labels a key another catalog entry names by that entry's label", () => {
    const r = readRecord({ tool: "something_else", min_size: 64, no_overlays: true }, LABELLED)!;
    expect(r.settings.map((s) => [s.label, s.value])).toEqual([
      ["Ignore specks smaller than", "64"],
      ["Save overlay images", "Off"],
    ]);
  });
});

const env = {
  python: "3.13.5",
  packages: { fluorostats: "0.9.1", numpy: "2.4.6" },
  fluorostats_commit: "42ebbe5",
  optional_readers: { oiffile: true, nd2: false },
};

const depth = {
  tool: "depth",
  status: "complete",
  manifest: "/exp/manifest.json",
  resolved: {
    title: "FITC-dextran penetration",
    signal_label: "FITC-dextran",
    channel: 0,
    reducer: "mean",
    n_surface: 3,
    auc_windows_um: [[0, 100], [0, 200], "full"],
    output_dir: "/exp/results",
    surface: "detect",
    fit_offset: false,
    fit_r2_threshold: 0.85,
    groups: [
      { name: "Glass", background: "/d/Glass/control.oib", stacks: [{ label: "1", path: "/d/a" }, { label: "2", path: "/d/b" }, { label: "3", path: "/d/c" }] },
      {
        name: "Agar 1%",
        background: "/d/Agar/control.oib",
        stacks: [{ label: "1", path: "/d/e" }, { label: "2", path: "/d/f" }, { label: "3", path: "/d/g" }, { label: "x", path: "/d/h", role: "aux" }],
      },
    ],
  },
  files_read: { stacks: ["/d/a", "/d/b", "/d/a"], backgrounds: ["/d/Glass/control.oib"], output_dir: "/exp/results" },
  _environment: env,
};

const quant3d = {
  tool: "quant3d",
  status: "complete",
  input_dir: "/d/B",
  output_dir: "/out",
  condition_from: "parent",
  channel: null,
  threshold: "otsu",
  threshold_scale: 0.9,
  min_size: 64,
  sigma: 1.0,
  bg_radius: 0,
  no_skeleton: false,
  overwrite: true,
  input_path: "/d/B",
  output_path: "/out",
  files_read: { files: ["/d/B/b1.tif", "/d/B/b2.tif"], output_dir: "/out" },
  _environment: env,
};

describe("readRecord", () => {
  it("reads a manifest run: version, settings, conditions, files", () => {
    const r = readRecord(depth)!;
    expect(r).toMatchObject({
      tool: "depth",
      toolLabel: "depth", // the catalog title once it has loaded
      complete: true,
      version: "0.9.1",
      commit: "42ebbe5",
      python: "3.13.5",
      title: "FITC-dextran penetration",
      outputDir: "/exp/results",
    });
    expect(r.settings.find((s) => s.key === "auc_windows_um")?.value).toBe("0–100 µm, 0–200 µm, full depth");
    expect(r.settings.some((s) => s.key === "groups" || s.key === "title" || s.key === "output_dir")).toBe(false);
    expect(r.conditions).toEqual([
      { name: "Glass", primary: 3, aux: 0, background: ["/d/Glass/control.oib"] },
      { name: "Agar 1%", primary: 3, aux: 1, background: ["/d/Agar/control.oib"] },
    ]);
    expect(r.inputs).toEqual([
      { label: "Stacks", paths: ["/d/a", "/d/b"] },
      { label: "Blanks", paths: ["/d/Glass/control.oib"] },
    ]);
    expect(r.readers).toEqual([
      ["oiffile", true],
      ["nd2", false],
    ]);
  });

  it("reads a folder run's flat settings", () => {
    const r = readRecord(quant3d)!;
    expect(r.settings.map((s) => s.key)).toEqual([
      "condition_from",
      "channel",
      "threshold",
      "threshold_scale",
      "min_size",
      "sigma",
      "bg_radius",
      "no_skeleton",
    ]);
    expect(r.settings.find((s) => s.key === "channel")?.value).toBe("Chosen automatically");
    expect(r.settings.find((s) => s.key === "sigma")?.value).toBe("1 px");
    expect(r.inputs[0]).toEqual({ label: "Input folder", paths: ["/d/B"] });
    expect(r.outputDir).toBe("/out");
  });

  it("marks an incomplete record and rejects a missing one", () => {
    expect(readRecord({ ...depth, status: "incomplete" })!.complete).toBe(false);
    // a run that finished without the stacks it names finished: Record says Incomplete, never "Did not finish"
    expect(readRecord({ ...depth, status: "incomplete", failures: [{ condition: "A", file: "s2.tif", error: "flat" }] })!.complete).toBe(true);
    expect(readRecord(null)).toBeNull();
    expect(readRecord(undefined)).toBeNull();
  });
});

describe("settings in words", () => {
  it("labels known and unknown keys", () => {
    const params = recordParams("depth", LABELLED);
    expect(settingLabel("n_surface", params)).toBe("Surface slices to normalise by");
    expect(settingLabel("params.enrich", params)).toBe("Brighter than surroundings by");
    expect(settingLabel("brand_new_um")).toBe("Brand new");
    expect(settingLabel("other.min_size", params)).toBe("Ignore specks smaller than (other)");
    expect(settingLabel("plot_colors")).toBe("Plots: condition colours");
  });

  it("formats values with units", () => {
    expect(settingValue("min_diameter_um", 20)).toBe("20 µm");
    expect(settingValue("smooth_sigma_um", [5, 7.5, 7.5])).toBe("5, 7.5, 7.5 µm");
    expect(settingValue("downsample_xy", 2)).toBe("2×");
    expect(settingValue("retention_depths_um", [])).toBe("None");
    expect(settingValue("figures", true)).toBe("Drawn for every stack");
    expect(settingValue("fit_offset", false)).toBe("Without an offset");
    expect(settingValue("brand_new_switch", true)).toBe("On");
    expect(settingValue("x", { a: 1 })).toBe('{"a":1}');
  });
});

describe("settings as the analysis form labels them", () => {
  const param = (p: Partial<Param> & Pick<Param, "name" | "label" | "kind">): Param => ({
    help: "",
    default: null,
    min: null,
    max: null,
    step: null,
    unit: null,
    choices: null,
    choice_labels: null,
    advanced: false,
    invert: false,
    ...p,
  });
  const catalog: Analysis[] = [
    {
      id: "domains",
      outputs: {},
      title: "Bright regions in a material",
      summary: "",
      input: "manifest",
      needs: "",
      uses_blank: true,
      previewable: true,
      tested_metrics: ["volume_fraction", "density_per_mm3"],
      manifest_fields: [],
      group_fields: [],
      params: [
        param({ name: "channel", label: "Signal channel", kind: "channel" }),
        param({ name: "surface", label: "Gel surface", kind: "choice", choice_labels: { detect: "Detect automatically" } }),
        param({ name: "reducer", label: "Slice average", kind: "choice" }),
        param({ name: "enrich", label: "Brighter than surroundings by", kind: "number", unit: "×" }),
        param({ name: "background_sigma_um", label: "Surroundings scale", kind: "number", unit: "µm" }),
      ],
    },
    {
      id: "quant3d",
      outputs: {},
      title: "3D network and coverage",
      summary: "",
      input: "folder",
      needs: "",
      uses_blank: false,
      previewable: true,
      tested_metrics: [],
      manifest_fields: [],
      group_fields: [],
      params: [param({ name: "no_overlays", label: "Save overlay images", kind: "boolean", invert: true })],
    },
  ];
  const domains = {
    tool: "domains",
    status: "complete",
    resolved: {
      channel: 1,
      channel_names: ["DAPI", "FITC-dextran"],
      surface: "detect",
      reducer: "median",
      windows: [[0, 100], ["full"]],
      figures: true,
      params: { enrich: 1.5, background_sigma_um: 100 },
      unknown_knob_um: 4,
    },
  };
  const byKey = (r: ReturnType<typeof readRecord>) => new Map(r!.settings.map((s) => [s.key, s]));

  it("uses the catalog's labels, choice labels and units", () => {
    const r = byKey(readRecord(domains, catalog));
    expect(r.get("surface")).toMatchObject({ label: "Gel surface", value: "Detect automatically" });
    expect(r.get("params.enrich")).toMatchObject({ label: "Brighter than surroundings by", value: "1.5×" });
    expect(r.get("params.background_sigma_um")).toMatchObject({ label: "Surroundings scale", value: "100 µm" });
    expect(r.get("figures")).toMatchObject({ label: "Figures", value: "Drawn for every stack" });
    expect(r.get("unknown_knob_um")).toMatchObject({ label: "Unknown knob", value: "4 µm" });
    expect(r.get("reducer")?.value).toBe("Median");
    expect(r.has("channel_names")).toBe(false);
    expect(r.has("windows")).toBe(false);
  });

  it("names channels when the record has their names", () => {
    expect(byKey(readRecord(domains, catalog)).get("channel")).toMatchObject({ label: "Signal channel", value: "FITC-dextran" });
    const bare = { ...domains, resolved: { ...domains.resolved, channel_names: undefined } };
    expect(byKey(readRecord(bare, catalog)).get("channel")?.value).toBe("Channel 2"); // index 1, counted from 1 as the form counts
    // a reader's stand-in ("Ch2") is no dye: the channel is named by its place, as the form names it
    const standIn = { ...domains, resolved: { ...domains.resolved, channel_names: ["Ch1", "Ch2"] } };
    expect(byKey(readRecord(standIn, catalog)).get("channel")?.value).toBe("Channel 2");
    // the quant commands record the --channel option as typed: "0" is the first channel, not a "0"
    const typed = { ...bare, resolved: { ...bare.resolved, channel: "0" } };
    expect(byKey(readRecord(typed, catalog)).get("channel")?.value).toBe("Channel 1");
  });

  it("reads inverted switches the way the form shows them", () => {
    expect(describeSetting("no_overlays", false, new Map(catalog[1]!.params.map((p) => [p.name, p])))).toEqual({
      key: "no_overlays",
      label: "Save overlay images",
      value: "On",
    });
  });

  it("names the analysis by the catalog title", () => {
    expect(readRecord(domains, catalog)!.toolLabel).toBe("Bright regions in a material");
    expect(readRecord(domains)!.toolLabel).toBe("domains");
  });
});

describe("methodsParagraph", () => {
  it("describes a depth run from its record only", () => {
    const text = methodsParagraph(depth);
    expect(text).toContain("fluorostats 0.9.1 (Python 3.13.5)");
    expect(text).toContain("(FITC-dextran)");
    expect(text).not.toMatch(/channel \d/);
    // the channel's own name, as the run recorded it, over the figures' default "Signal"
    const named = { ...depth, resolved: { ...depth.resolved, signal_label: "Signal", channel_names: ["Alexa Fluor 488"] } };
    expect(methodsParagraph(named)).toContain("(Alexa Fluor 488)");
    // with no name recorded, its place in words
    const bare = { ...depth, resolved: { ...depth.resolved, signal_label: undefined, channel_names: undefined } };
    expect(methodsParagraph(bare)).toContain("(first channel)");
    // the analysis's default figure label ("Signal") names no channel
    const unnamed = { ...depth, resolved: { ...depth.resolved, signal_label: "Signal", channel_names: undefined } };
    const served = CATALOG.map((a) => (a.id === "depth" ? { ...a, tested_metrics: [], params: [{ name: "signal_label", default: "Signal" } as Param] } : a));
    expect(methodsParagraph(unnamed, served)).toContain("For each z-stack (first channel)");
    expect(text).toContain("surface detected locally");
    expect(text).toContain("first 3 slices");
    expect(text).toContain("0–100 µm, 0–200 µm and full depth");
    expect(text).toContain("R² below 0.85");
    expect(text).toContain("Glass (n = 3) and Agar 1% (n = 3)");
    expect(text).toContain("One additional field was analysed");
    expect(text).toContain("Mann–Whitney U");
    expect(text).toContain("Library source revision 42ebbe5.");
  });

  it("says what a run did with blanks: files left out of the samples, stacks deeper than their blank", () => {
    expect(readRecord(depth)!.shortBlanks).toEqual([]);
    expect(methodsParagraph(depth)).not.toContain("did not reach");
    const short = [{ group: "Glass", stack: "Glass 1", blank_depth_um: 475.2, stack_depth_um: 499.2 }, { group: "x" }];
    const held = { ...depth, blank_shorter_than_stacks: short };
    expect(readRecord(held)!.shortBlanks).toEqual([{ group: "Glass", stack: "Glass 1", blankDepth: 475.2, stackDepth: 499.2 }]);
    expect(readRecord(held)!.settings.some((s) => s.key === "blank_shorter_than_stacks")).toBe(false);
    expect(methodsParagraph(held)).toContain(
      "For one stack (Glass 1), the blank did not reach the stack's full depth (blank to 475.2 µm, stack to 499.2 µm); below the blank's last slice, that slice's level was subtracted.",
    );
    const two = [short[0]!, { group: "Agar", stack: "Agar 2", blank_depth_um: 480, stack_depth_um: 504 }];
    expect(methodsParagraph({ ...depth, blank_shorter_than_stacks: two })).toContain("For 2 stacks, the blank did not reach the stack's full depth (blanks to 475.2–480 µm, stacks to 499.2–504 µm)");
    // a depth summed from z-steps carries binary noise: it reads at the step's precision
    const noisy = [{ group: "Agar", stack: "Agar 2", blank_depth_um: 475.2, stack_depth_um: 484.79999999999995 }];
    expect(methodsParagraph({ ...depth, blank_shorter_than_stacks: noisy })).toContain("(blank to 475.2 µm, stack to 484.8 µm)");
    expect(settingValue("alpha", 0.05 / 18)).toBe("0.00277778");
    expect(readRecord(depth)!.sizedBlanks).toEqual([]);
    expect(methodsParagraph(depth)).not.toContain("pixels");
    const sized = [{ group: "Glass", stack: "Glass short 1", stack_yx: [1024, 1024], blank_yx: [512, 512] }, { group: "x", stack_yx: [3] }];
    const other = { ...depth, blank_size_differs: sized };
    expect(readRecord(other)!.sizedBlanks).toEqual([{ group: "Glass", stack: "Glass short 1", stackYX: [1024, 1024], blankYX: [512, 512] }]);
    expect(readRecord(other)!.settings.some((s) => s.key === "blank_size_differs")).toBe(false);
    expect(methodsParagraph(other)).toContain(
      "For one stack (Glass short 1, 1024 × 1024 pixels), the blank was imaged at another size (512 × 512 pixels); only its per-slice level was subtracted, so its size did not enter the result.",
    );
    const sizedTwo = [sized[0]!, { group: "Agar", stack: "Agar short 1", stack_yx: [1024, 1024], blank_yx: [512, 512] }];
    expect(methodsParagraph({ ...depth, blank_size_differs: sizedTwo })).toContain("For 2 stacks, the blank was imaged at another size");
    const left = { ...quant3d, blanks_left_out: ["/d/B/blank.tif", 3] };
    expect(readRecord(left)!.blanksLeftOut).toEqual(["/d/B/blank.tif"]);
    expect(readRecord(left)!.settings.some((s) => s.key === "blanks_left_out")).toBe(false);
    expect(methodsParagraph(left)).toContain("One file (blank.tif) was chosen as a blank (no-dye control) and left out of the samples.");
    expect(methodsParagraph({ ...quant3d, blanks_left_out: ["/a", "/b"] })).toContain("Two files (a and b) were chosen as blanks (no-dye control) and left out of the samples.");
    const many = ["/a", "/b", "/c", "/d"];
    expect(methodsParagraph({ ...quant3d, blanks_left_out: many })).toContain("Four files were chosen as blanks (no-dye control) and left out of the samples.");
    expect(methodsParagraph(quant3d)).not.toContain("blank");
    const labels = { ...quant3d, label_images: "beside", label_images_left_out: ["/d/A/X 1 mask.tif"] };
    expect(readRecord(labels)!.labelsLeftOut).toEqual(["/d/A/X 1 mask.tif"]);
    expect(readRecord(labels)!.settings.some((s) => s.key.startsWith("label_images"))).toBe(false);
    expect(methodsParagraph(labels)).toContain("One file (X 1 mask.tif) named as a label image or mask was left out of the samples.");
    expect(methodsParagraph({ ...quant3d, label_images_left_out: ["/a", "/b"] })).toContain("Two files (a and b) named as label images or masks were left out of the samples.");
  });

  it("says which Live/Dead stacks had their channels taken by position, and whether they were counted", () => {
    const viability = { tool: "viability", status: "complete", resolved: { groups: [{ name: "Day 5", stacks: [{ label: "Day 5 (1)", path: "/d/1.oir" }] }] } };
    const flag = (stack: string, role: string) => ({ group: "Day 5", stack, role, note: "DAPI and Alexa Fluor 647" });
    expect(methodsParagraph(viability)).not.toContain("taken by position");
    expect(methodsParagraph({ ...viability, channel_flags: [flag("Day 5 (1)", "aux")] })).toContain(
      "For one stack (Day 5 (1)), no channel name identified the live or dead dye, so the channels were taken by position; it was kept out of the condition means and tests.",
    );
    expect(methodsParagraph({ ...viability, channel_flags: [flag("a", "primary"), flag("b", "primary")] })).toContain("For two stacks (a and b), no channel name identified the live or dead dye, so the channels were taken by position; they were counted in the condition means and tests.");
    expect(methodsParagraph({ ...viability, channel_flags: [flag("a", "aux"), flag("b", "primary")] })).toContain("; one of them was kept out of the condition means and tests.");
    expect(methodsParagraph({ ...viability, channel_flags: [flag("a", "aux"), flag("b", "aux")] })).toContain("they were kept out of the condition means and tests");
    expect(methodsParagraph({ ...viability, channel_flags: [flag("a", "primary")] })).toContain("it was counted in the condition means and tests");
    const four = ["a", "b", "c", "d"].map((s) => flag(s, "aux"));
    expect(methodsParagraph({ ...viability, channel_flags: four })).toContain("For four stacks, no channel name");
    expect(methodsParagraph({ ...viability, live_channel: 0, dead_channel: 1, resolved: { ...viability.resolved, live_channel: 0, dead_channel: 1 }, channel_flags: four })).not.toContain("taken by position");
  });

  it("never says the channels were identified by dye names when no name showed one, nor writes a placeholder as a dye", () => {
    const stacks = (n: number) => Array.from({ length: n }, (_, i) => ({ label: `s${i}`, path: `/d/s${i}.tif` }));
    const run = (n: number, extra: Record<string, unknown> = {}) => ({ tool: "viability", status: "complete", resolved: { groups: [{ name: "A", stacks: stacks(n) }], ...extra } });
    const flags = (n: number) => Array.from({ length: n }, (_, i) => ({ group: "A", stack: `s${i}`, role: "primary", note: "no channel name shows a live or dead dye (channels: none)" }));
    // no names at all (an ImageJ file), every stack by position
    const all = methodsParagraph({ ...run(2), channel_flags: flags(2) });
    expect(all).toContain("(live and dead channels taken by position, as no channel name showed a live or dead dye)");
    expect(all).not.toContain("identified by their channel names");
    // some stacks by name, some by position
    expect(methodsParagraph({ ...run(3), channel_flags: flags(1) })).toContain("(live and dead channels identified by their channel names except in the stacks named below, taken by position)");
    expect(methodsParagraph(run(2))).toContain("(live and dead channels identified by their channel names)");
    // one channel set, the other found: said apart
    expect(methodsParagraph({ ...run(2, { live_channel: 4 }), channel_flags: flags(2) })).toContain("(live channel 5, dead channel taken by position, as no channel name showed a dead dye)");
    expect(methodsParagraph(run(2, { dead_channel: 1 }))).toContain("(dead channel 2, live channel identified by its channel name)");
    // six channels named only "Ch1"…"Ch6": the numbers, never the placeholders, as if they were dyes
    const six = { ...run(2, { live_channel: 4, dead_channel: 5 }), channel_names: ["Ch1", "Ch2", "Ch3", "Ch4", "C5", "Channel 6"] };
    expect(methodsParagraph(six)).toContain("(live channel 5, dead channel 6)");
    expect(methodsParagraph({ ...six, channel_names: ["DAPI", "Ch2", "Ch3", "Ch4", "Calcein", "EthD-1"] })).toContain("(live channel Calcein, dead channel EthD-1)");
  });

  it("says when files named like blanks were measured as samples, in a folder run or an experiment", () => {
    // a run without blanks: a Control group's stacks are samples, only a name that says "blank" is noted
    const kept = { ...quant3d, files_read: { files: ["/d/Control/Control 1.tif", "/d/B/no fluo.tif", "/d/B/blank 2.tif", "/d/B/b1.tif"], output_dir: "/out" } };
    expect(readRecord(kept)!.blankNamedSamples).toEqual(["/d/B/no fluo.tif", "/d/B/blank 2.tif"]);
    expect(methodsParagraph(kept)).toContain("Two files named like a blank (no fluo.tif and blank 2.tif) were measured as samples, not as blanks.");
    // a control is a sample, in a run that takes blanks too: never called named like a blank
    const control = { ...depth, files_read: { stacks: ["/d/A/control.oib", "/d/Control/Control_1.tif"], backgrounds: ["/d/A/blank.oib"] } };
    expect(readRecord(control)!.blankNamedSamples).toEqual([]);
    expect(methodsParagraph(control)).not.toContain("named like a blank");
    const one = { ...depth, files_read: { stacks: ["/d/A/no dye.oib", "/d/A/Control_1.tif"], backgrounds: ["/d/A/blank.oib"] } };
    expect(methodsParagraph(one)).toContain("One file named like a blank (no dye.oib) was measured as a sample, not as a blank.");
    expect(methodsParagraph(depth)).not.toContain("named like a blank");
  });

  it("tests every pair when there are more than two conditions, and none with one", () => {
    const three = { ...depth, resolved: { ...depth.resolved, groups: [...depth.resolved.groups, { name: "C", stacks: [] }] } };
    expect(methodsParagraph(three)).toContain("Every pair of conditions was compared with two-sided Mann–Whitney U tests");
    expect(methodsParagraph(three)).toContain("correction across windows and pairs");
    const one = { ...depth, resolved: { ...depth.resolved, groups: depth.resolved.groups.slice(0, 1) } };
    expect(methodsParagraph(one)).not.toContain("Mann–Whitney");
  });

  it("names the test and correction the run's comparisons record, not an assumed one", () => {
    const three = { ...depth, resolved: { ...depth.resolved, groups: [...depth.resolved.groups, { name: "C", stacks: [] }] } };
    const mw = "Mann-Whitney U, two-sided";
    const rows = (metric: string, correction: string, n: number, test = mw) => Array.from({ length: n }, () => ({ metric, test, correction, p: 0.01 }));
    const auc = rows("auc_normalized", "Benjamini-Hochberg FDR across 18 window x group-pair tests", 18);
    const bh = methodsParagraph(three, undefined, testedOf(auc));
    expect(bh).toContain("Every pair of conditions was compared with two-sided Mann–Whitney U tests");
    expect(bh).toContain("(Benjamini–Hochberg false-discovery-rate correction across the 18 tests)");
    const single = methodsParagraph(depth, undefined, testedOf(rows("lambda_um", "none (single test; q = p)", 1)));
    expect(single).toContain("compared with a two-sided Mann–Whitney U test (a single test, not corrected)");
    expect(methodsParagraph(three, undefined, testedOf(rows("x", "Benjamini-Hochberg FDR across all tested rows", 6, "Kruskal-Wallis H")))).toContain(
      "compared with Kruskal–Wallis H tests (Benjamini–Hochberg false-discovery-rate correction across the 6 tests)",
    );
    // the AUC windows and λ are corrected apart: each family is counted on its own, never summed
    const lambda = [...rows("lambda_um", "Benjamini-Hochberg FDR across 1 group pairs", 1), { metric: "lambda_um", test: mw, correction: "Benjamini-Hochberg FDR across 1 group pairs", p: null }];
    const both = methodsParagraph(three, undefined, testedOf([...auc, ...lambda]));
    expect(both).toContain("(Benjamini–Hochberg false-discovery-rate correction across the 18 tests of normalised AUC; penetration constant λ was a single test, not corrected)");
    expect(both).not.toContain("19");
    expect(testedOf([])).toBeNull();
  });

  it("says no test ran, and why, when the run's comparisons table holds none", () => {
    const three = { ...depth, resolved: { ...depth.resolved, groups: [...depth.resolved.groups, { name: "C", stacks: [] }] } };
    // a header-only contrasts.csv (read: NO_TESTS), or rows whose every p is empty: nothing was compared
    for (const none of [NO_TESTS, testedOf([{ metric: "auc_normalized", test: "Mann-Whitney U, two-sided", correction: "", p: null }])]) {
      const text = methodsParagraph(three, undefined, none);
      expect(text).not.toContain("Mann–Whitney");
      expect(text).not.toContain("compared with");
      expect(text).toContain("No pair of conditions was tested");
    }
    // the conditions' sizes give the reason when they are why (a test needs two samples on each side)
    const sized = (n: number) => ({ ...three, resolved: { ...three.resolved, groups: three.resolved.groups.map((g) => ({ ...g, stacks: Array.from({ length: n }, (_, i) => ({ path: `/d/${g.name}/${i}`, label: `${i}` })) })) } });
    expect(methodsParagraph(sized(2), undefined, NO_TESTS)).toContain("No pair of conditions was tested: the run saved no tests (its table of comparisons is empty), so no p-value is reported.");
    expect(methodsParagraph(sized(1), undefined, NO_TESTS)).toContain("No pair of conditions was tested: a test needs at least two samples in each condition compared, and no two conditions had them.");
    // not yet read, or no table at all: what the analysis runs by default, as before
    expect(methodsParagraph(three, undefined, null)).toContain("Mann–Whitney U tests");
  });

  it("states only the domain settings that were changed", () => {
    const domains = {
      tool: "domains",
      resolved: { channel: 1, surface: "detect", downsample_xy: 2, params: { enrich: 1.5 }, groups: depth.resolved.groups },
      _environment: env,
    };
    const text = methodsParagraph(domains);
    expect(text).toContain("Segmentation settings: enrichment threshold 1.5.");
    expect(text).toContain("pooled 2× laterally");
    expect(methodsParagraph({ ...domains, resolved: { ...domains.resolved, params: {} } })).toContain("library's default settings");
  });

  it("describes viability and quantification runs", () => {
    const viability = {
      tool: "viability",
      resolved: { live_channel: 0, dead_channel: 1, seg: { method: "otsu", min_size: 32 }, count_method: "all", groups: [{ name: "Day 1", stacks: [{}] }] },
      _environment: env,
    };
    // channels as the interface numbers them (from 1), or by name when the run recorded them
    expect(methodsParagraph(viability)).toMatch(/live channel 1, dead channel 2.*otsu thresholding, removing objects below 32 pixels.*\(counting method: all\)/);
    const catalog = [
      {
        id: "viability",
        params: [
          { name: "count_method", choice_labels: { cc: "Separate objects" } },
          { name: "opening", choice_labels: { disk: "Per slice" } },
        ],
        tested_metrics: [],
      },
    ] as unknown as Analysis[];
    const tuned = { ...viability, resolved: { ...viability.resolved, seg: { method: "otsu", threshold_scale: 0.8, opening: "disk" }, count_method: "cc" } };
    expect(methodsParagraph(tuned, catalog)).toContain("otsu thresholding scaled by 0.8, cleaned by morphological opening (a disk of radius 1 pixel on the projections; the 3D masks, used only for the live volume fraction and how much the projections overstate it, with a disk of radius 1 pixel on each slice), giving");
    expect(methodsParagraph(tuned, catalog)).toContain("(counting method: separate objects)");
    const named = { ...viability, resolved: { ...viability.resolved, channel_names: ["Alexa Fluor 488", "PI"] } };
    expect(methodsParagraph(named)).toContain("(live channel Alexa Fluor 488, dead channel PI)");
    const automatic = { ...viability, resolved: { ...viability.resolved, live_channel: null, dead_channel: null } };
    expect(methodsParagraph(automatic)).toContain("(live and dead channels identified by their channel names)");
    const q = methodsParagraph(quant3d);
    expect(q).toContain("on 2 z-stacks, grouped into conditions by the folder each file is in");
    expect(q).toContain("Gaussian σ = 1 px in-plane");
    expect(q).not.toContain("background-subtracted");
    expect(q).toContain("skeleton length and branching");
    expect(q).not.toContain("Objects were counted");
  });

  it("states an object count, and its split, when the run counted objects", () => {
    const counted = methodsParagraph({ ...quant3d, count_objects: true, split_min_distance_um: 0 });
    expect(counted).toContain("Objects were counted as connected regions of the segmented signal, and reported as their number, density per mm³ and their median equivalent-sphere diameter.");
    const split = methodsParagraph({ ...quant3d, tool: "quant2d", count_objects: false, split_min_distance_um: 4 });
    expect(split).toContain("touching objects first split by a distance-transform watershed (split distance 4 µm)");
    expect(split).toContain("density per mm² and their median equivalent-circle diameter");
  });

  it("names the tested metrics from the catalog in the metric dictionary's words", () => {
    const catalog = [{ id: "depth", title: "Dye penetration with depth", params: [], tested_metrics: ["auc_normalized", "lambda_um"] }] as unknown as Analysis[];
    expect(methodsParagraph(depth, catalog)).toContain("Mann–Whitney U tests on normalised AUC of each window and penetration constant λ (Benjamini–Hochberg");
    // Without the catalog the tests are still stated, without the list.
    expect(methodsParagraph(depth)).toContain("Mann–Whitney U tests (Benjamini–Hochberg");
  });

  it("names only the measures the run's comparisons record a test of", () => {
    const catalog = [{ id: "depth", title: "Dye penetration with depth", params: [], tested_metrics: ["auc_normalized", "lambda_um"] }] as unknown as Analysis[];
    const mw = "Mann-Whitney U, two-sided";
    // λ could not be tested (no accepted fit in one condition): contrasts.csv has AUC rows only
    const auc = Array.from({ length: 4 }, () => ({ metric: "auc_normalized", test: mw, correction: "Benjamini-Hochberg FDR across 4 windows", p: 0.33 }));
    const text = methodsParagraph(depth, catalog, testedOf(auc));
    expect(text).toContain("Mann–Whitney U tests on normalised AUC of each window (Benjamini–Hochberg false-discovery-rate correction across the 4 tests)");
    expect(text).not.toContain("penetration constant λ (");
    // a λ row without a p value was not a test either
    const untested = methodsParagraph(depth, catalog, testedOf([...auc, { metric: "lambda_um", test: mw, correction: "", p: null }]));
    expect(untested).toContain("on normalised AUC of each window (");
  });

  it("says when no blank was subtracted", () => {
    const groups = depth.resolved.groups.map(({ background: _, ...g }) => g);
    const text = methodsParagraph({ ...depth, resolved: { ...depth.resolved, groups }, files_read: { stacks: ["/d/a"] } });
    expect(text).toContain("without blank subtraction");
    expect(text).not.toContain("blank (no-fluorophore) stack was subtracted");
  });

  it("is empty without a record", () => {
    expect(methodsParagraph(null)).toBe("");
  });
});

describe("a run's incomplete status", () => {
  it("names stacks the run finished without (failures, or those a rerun left out), never a run that stopped", () => {
    expect(namesMissed({ tool: "quant3d", status: "incomplete", failures: [{ condition: "B", file: "cut.tif", error: "truncated" }] })).toBe(true);
    expect(namesMissed({ tool: "domains", status: "incomplete", skipped: ["/d/B/b1.tif"] })).toBe(true);
    // the marker of a run still going, or stopped, holds its tool alone: its outputs may be missing
    expect(namesMissed({ tool: "depth", status: "incomplete" })).toBe(false);
    expect(namesMissed({ tool: "depth", status: "incomplete", failures: [], skipped: [] })).toBe(false);
  });
});

describe("facts of a run beside its settings", () => {
  it("counts the figures saved once, names the conditions file in words, a grid as rows × columns, and hides an unused branch length", () => {
    const r = readRecord({ tool: "viability", resolved: { figures: true, groups: [] }, figures: ["a.png", "b.png"], figure_labels: {}, mip_columns: [] })!;
    expect(r.settings.filter((s) => s.key === "figures").map((s) => [s.label, s.value])).toEqual([["Figures", "Drawn for every stack"], ["Figures saved", "2 files"]]);
    const q = readRecord({ tool: "quant3d", conditions: "/tmp/x/conditions.json", tile_grid: "5,5", prune: false, min_branch_length: 5 })!;
    const by = new Map(q.settings.map((s) => [s.key, s.value]));
    expect([by.get("conditions"), by.get("tile_grid"), by.has("min_branch_length")]).toEqual(["As set in the experiment (below)", "5 × 5", false]);
  });
});
