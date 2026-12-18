import type { RunFile } from "@/api/types";
import { figureCaption, figureTitle, groupFigures, neighbour, sampleNames, savedName, sheetCaption, unplottedNote } from "./figures";

const f = (name: string, kind: RunFile["kind"] = name.endsWith(".pdf") ? "pdf" : "image"): RunFile => ({
  name,
  path: `/run/${name}`,
  kind,
  size: 10,
});

describe("a Live/Dead run's figures (aes 16, ld A-a, ud R19)", () => {
  it("lists the box plots together, then each stack's image last, by condition, named by its sample alone", () => {
    const files = [f("Day_5_Gel_1_livedead.png"), f("fig_viability_box.png"), f("Day_1_Gel_1_livedead.png"), f("fig_live_frac_3d_box.png")];
    const names = new Map([
      ["Day_1_Gel_1_livedead", "Day 1 Gel (1)"],
      ["Day_5_Gel_1_livedead", "Day 5 Gel (1)"],
    ]);
    const groups = groupFigures(files, names, { conditions: ["Day 1", "Day 5"] });
    expect(groups.map((g) => g.id)).toEqual(["figures", "stack"]);
    expect(groups[0]!.figures.every((x) => /box plot$/.test(x.title))).toBe(true);
    expect(groups[1]!.figures.map((x) => [x.condition, x.short])).toEqual([
      ["Day 1", "Gel (1)"],
      ["Day 5", "Gel (1)"],
    ]);
  });
});

describe("groupFigures", () => {
  const files = [
    f("fig_depth_normalized.png"),
    f("fig_depth_normalized.pdf"),
    f("fig_auc_normalized_0_100um.pdf"),
    f("figures/Gel A_10_qc.png"),
    f("figures/Gel A_2_qc.png"),
    f("figures/Gel A_2_3d.png"),
    f("overlays/b1_overlay.png"),
    f("render3d/Gel A 1.png"),
    f("qc/Gel A 1 slices.png"),
    f("table.csv", "table"),
  ];
  const groups = groupFigures(files);

  it("groups by what the figure shows, in a fixed order", () => {
    expect(groups.map((g) => g.id)).toEqual(["figures", "qc", "3d", "overlay"]);
    expect(groups[1]!.figures.map((x) => x.stem)).toEqual(["qc/Gel A 1 slices", "figures/Gel A_2_qc", "figures/Gel A_10_qc"]);
    expect(groups[2]!.figures.map((x) => x.stem)).toEqual(["render3d/Gel A 1", "figures/Gel A_2_3d"]);
  });

  it("pairs a PNG with its PDF and keeps PDF-only figures", () => {
    const summary = groups[0]!.figures;
    const depth = summary.find((x) => x.stem === "fig_depth_normalized")!;
    expect(depth.image?.name).toBe("fig_depth_normalized.png");
    expect(depth.pdf?.name).toBe("fig_depth_normalized.pdf");
    const auc = summary.find((x) => x.stem === "fig_auc_normalized_0_100um")!;
    expect(auc.image).toBeNull();
    expect(auc.pdf).not.toBeNull();
  });

  it("ignores non-figures and returns nothing for no figures", () => {
    expect(groupFigures([f("a.csv", "table")])).toEqual([]);
  });
});

describe("the Figures list's order (r10 walk-1 A5, injection L3, ood P54)", () => {
  it("leads with the summary figures in the board's order, the per-stack images last", () => {
    const files = [f("fig_auc_absolute_0_100um.png"), f("fig_depth_absolute.png"), f("fig_auc_normalized_0_100um.png"), f("figures/Gel A_1_qc.png"), f("overlays/Gel A/s1_overlay.png")];
    const groups = groupFigures(files, new Map(), { measures: ["auc_normalized_0_100um", "auc_absolute_0_100um"] });
    expect(groups.map((g) => g.id)).toEqual(["figures", "qc", "overlay"]);
    expect(groups[0]!.figures.map((x) => x.stem)).toEqual(["fig_auc_normalized_0_100um", "fig_auc_absolute_0_100um", "fig_depth_absolute"]);
  });

  it("orders per-stack images by the run's conditions, then their stacks naturally, each named by its file under its condition", () => {
    const files = ["Gel A/s 3 better", "Gel A/s 3", "Gel B/b_1", "Gel A/s 1_2", "Gel A/s 1"].map((n) => f(`overlays/${n}_overlay.png`));
    const [overlays] = groupFigures(files, new Map(), { conditions: ["Gel B", "Gel A"] });
    expect(overlays!.figures.map((x) => [x.condition, x.short])).toEqual([
      ["Gel B", "b_1"],
      ["Gel A", "s 1"],
      ["Gel A", "s 1_2"],
      ["Gel A", "s 3"],
      ["Gel A", "s 3 better"],
    ]);
    // a quality check named by its sample: under its condition, the sample alone
    const names = new Map([["Gel A_1", "Gel A S1"]]);
    const [qc] = groupFigures([f("figures/Gel A_1_qc.png")], names, { conditions: ["Gel A"] });
    expect(qc!.figures.map((x) => [x.condition, x.short])).toEqual([["Gel A", "S1"]]);
  });

  it("suggests the shown title as a saved file's name, without characters a folder refuses", () => {
    expect(savedName("Absolute AUC, 0–40 µm", "fig_auc_absolute_0_40um.png")).toBe("Absolute AUC, 0–40 µm.png");
    expect(savedName("Gel A/B · 1: check?", "x.pdf")).toBe("Gel A-B · 1- check-.pdf");
    expect(savedName("", "strip_nuclei_count.svg")).toBe("strip_nuclei_count.svg");
  });
});

describe("captions from sample names", () => {
  const config = {
    tool: "domains",
    resolved: {
      groups: [
        { name: "Gel A", stacks: [{ label: "S1", path: "/a" }] },
        { name: "Gel B", stacks: [{ label: "Gel B 1.5 % dextran 2", path: "/b" }, { label: 7 }, null] },
      ],
    },
    figure_labels: { S1: "S1", "Gel B_1_5_dextran_2": "Gel B 1.5 % dextran 2", odd: 3 },
  };
  const names = sampleNames(config);

  it("maps the run's figure stems to sample names, naming the condition once", () => {
    expect([...names]).toEqual([
      ["S1", "Gel A S1"],
      ["Gel B_1_5_dextran_2", "Gel B 1.5 % dextran 2"],
    ]);
  });

  it("captions per-stack figures with the sample and what they show", () => {
    expect(figureCaption("figures/Gel B_1_5_dextran_2_qc", "qc", names)).toBe("Gel B 1.5 % dextran 2, quality check");
    expect(figureCaption("figures/S1_3d", "3d", names)).toBe("Gel A S1, 3D");
    // on the contact sheet, under its group's title, the caption is the sample alone
    expect(sheetCaption("Gel A S1, 3D")).toBe("Gel A S1");
    expect(sheetCaption("Gel B 1.5 % dextran 2, quality check")).toBe("Gel B 1.5 % dextran 2");
    expect(figureCaption("figures/S9_qc", "qc", names)).toBe("S9 qc");
    const groups = groupFigures([f("figures/S1_qc.png"), f("figures/S1_3d.png"), f("fig_depth.png")], names);
    expect(groups.map((g) => g.figures.map((x) => x.title))).toEqual([["Depth"], ["Gel A S1, quality check"], ["Gel A S1, 3D"]]);
  });

  it("returns no names for records without figure labels, so figures keep their stems", () => {
    expect(sampleNames(null).size).toBe(0);
    expect(sampleNames({ tool: "quant3d" }).size).toBe(0);
    expect(sampleNames({ ...config, figure_labels: undefined }).size).toBe(0);
  });
});

describe("figure titles and navigation", () => {
  it("turns file names into readable titles", () => {
    // a figure of a measure is captioned with the metric dictionary's name
    expect(figureTitle("fig_auc_normalized_0_100um")).toBe("Normalised AUC, 0–100 µm");
    expect(figureTitle("figures/auc_absolute_0_200um")).toBe("Absolute AUC, 0–200 µm");
    // a scoring run's figure by what it shows, never its file stem "Scores f1" (design r5 R5-3)
    expect(figureTitle("scores_f1")).toBe("F1 per image");
    expect(figureTitle("fig_lambda_um")).toBe("Penetration constant λ");
    // the signal left at a depth asked for, as its own figure (r14 paper L9)
    expect(figureTitle("fig_retention_240um")).toBe("Signal left at 240 µm");
    expect(figureTitle("fig_retention_12p5um")).toBe("Signal left at 12.5 µm");
    // switched-on measures with no figure are named, never left out in silence (r15 quant walk S13)
    const files = ["plots/volume_fraction_box.png", "plots/n_objects_bar.png"].map((name) => ({ name, path: `/r/${name}`, kind: "image" }) as RunFile);
    const on = [{ column: "n_objects", label: "Objects counted" }, { column: "nn_dist_um", label: "NN distance (µm)" }, { column: "clark_evans_R", label: "Spacing pattern" }];
    expect(unplottedNote(on, files)).toBe("2 measures switched on for this run have no figure here: NN distance (µm) and Spacing pattern. The Summary charts them.");
    expect(unplottedNote(on.slice(0, 1), files)).toBe("");
    expect(unplottedNote(on, [])).toBe("");
    // a table column the catalog does not know, plotted, in words as its axis (r15 quant walk N-L6)
    expect([figureTitle("strip_nn_dist_um"), figureTitle("nucleus_vol_cv_strip")]).toEqual(["NN distance (µm), dot plot", "Nucleus volume CV, dot plot"]);
    expect(figureTitle("figures/Gel A-Gel B_1_2_qc")).toBe("Gel A-Gel B 1 2 qc");
  });

  it("captions a segmentation overlay with its condition and sample, each once", () => {
    expect(figureCaption("overlays/Tube A/1_overlay", "overlay", new Map())).toBe("Tube A · 1");
    expect(figureCaption("overlays/P001/P001_biopsy1.ome_overlay", "overlay", new Map())).toBe("P001_biopsy1");
    expect(figureCaption("overlays/Gel A/Gel A_2_overlay", "overlay", new Map())).toBe("Gel A_2");
    expect(figureCaption("overlays/b1_overlay", "overlay", new Map())).toBe("b1");
  });

  it("names a per-stack live/dead figure by condition and sample once", () => {
    // the run names it <condition>_<label>_livedead, and the label may start with the condition again
    expect(figureTitle("figures/Day_1_Day_1_Gel A_1_day_1_livedead")).toBe("Day 1 Gel A 1 day 1, live/dead");
    expect(figureTitle("figures/Gel A_1_day_Gel A_1_day_1_livedead")).toBe("Gel A 1 day 1, live/dead");
    expect(figureTitle("figures/Gel A_1_day_Gel A_1_day_Gel A_1_day_1_livedead")).toBe("Gel A 1 day 1, live/dead");
    expect(figureTitle("figures/dense_dense_4_livedead")).toBe("Dense 4, live/dead");
    // a viability run records each stem's label: the caption is the label, the condition once
    const config = { figure_labels: { "Gel A_1_day_Gel A_1_day_1_livedead": "Gel A 1 day (1)" }, resolved: { groups: [{ name: "Gel A 1 day", stacks: [{ label: "Gel A 1 day (1)" }] }] } };
    expect(figureCaption("figures/Gel A_1_day_Gel A_1_day_1_livedead", "stack", sampleNames(config))).toBe("Gel A 1 day (1)");
  });

  it("titles a box, bar or strip plot of one measure by the measure and its kind, so a bar and a box never share a name", () => {
    expect(["figures/live_cov_frac_box", "figures/viability_area_box", "figures/live_frac_3d_box", "strip_live_density_permm2"].map(figureTitle)).toEqual([
      "Live coverage, box plot",
      "Viability (by area), box plot",
      "Live volume fraction (3D), box plot",
      "Live cells per mm², dot plot",
    ]);
    expect(["coverage_morans_i_bar", "coverage_morans_i_box"].map(figureTitle)).toEqual(["Coverage clustering, bar chart", "Coverage clustering, box plot"]);
    expect(figureTitle("plots/euler_number_bar")).toBe("Euler number, bar chart");
  });

  it("names a summary figure by the measure it draws, as the dictionary does, not by its file name", () => {
    expect(figureTitle("fig_auc_normalized_0_100um")).toBe("Normalised AUC, 0–100 µm");
    expect(figureTitle("fig_auc_absolute_0_100um")).toBe("Absolute AUC, 0–100 µm");
    expect(figureTitle("fig_depth_absolute")).toBe("Intensity against depth");
    expect(figureTitle("fig_depth_normalized")).toBe("Normalised intensity against depth");
    expect(figureTitle("fig_auc_retention_multiwindow")).toBe("Fraction retained per window");
    // a figure of no known measure keeps its name in words
    expect(figureTitle("fig_overview_panel")).toBe("Overview panel");
  });

  it("wraps around", () => {
    expect(neighbour(3, 2, 1)).toBe(0);
    expect(neighbour(3, 0, -1)).toBe(2);
    expect(neighbour(0, 0, 1)).toBe(-1);
  });
});
