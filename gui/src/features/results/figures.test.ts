import type { RunFile } from "@/api/types";
import { figureCaption, figureTitle, groupFigures, neighbour, sampleNames, sheetCaption } from "./figures";

const f = (name: string, kind: RunFile["kind"] = name.endsWith(".pdf") ? "pdf" : "image"): RunFile => ({
  name,
  path: `/run/${name}`,
  kind,
  size: 10,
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
    expect(groups.map((g) => g.id)).toEqual(["qc", "3d", "overlay", "figures"]);
    expect(groups[0]!.figures.map((x) => x.stem)).toEqual(["figures/Gel A_2_qc", "figures/Gel A_10_qc", "qc/Gel A 1 slices"]);
    expect(groups[1]!.figures.map((x) => x.stem)).toEqual(["figures/Gel A_2_3d", "render3d/Gel A 1"]);
  });

  it("pairs a PNG with its PDF and keeps PDF-only figures", () => {
    const summary = groups[3]!.figures;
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
    expect(groups.map((g) => g.figures.map((x) => x.title))).toEqual([["Gel A S1, quality check"], ["Gel A S1, 3D"], ["Depth"]]);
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
    expect(figureTitle("fig_lambda_um")).toBe("Penetration constant λ");
    expect(figureTitle("figures/Gel A-Gel B_1_2_qc")).toBe("Gel A-Gel B 1 2 qc");
  });

  it("captions a segmentation overlay with its condition and sample, each once", () => {
    expect(figureCaption("overlays/Tube A/1_overlay", "overlay", new Map())).toBe("Tube A · 1");
    expect(figureCaption("overlays/P001/P001_biopsy1.ome_overlay", "overlay", new Map())).toBe("P001 biopsy1");
    expect(figureCaption("overlays/Gel A/Gel A_2_overlay", "overlay", new Map())).toBe("Gel A 2");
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
    expect(figureTitle("fig_auc_retention_multiwindow")).toBe("Signal retained, window by window");
    // a figure of no known measure keeps its name in words
    expect(figureTitle("fig_overview_panel")).toBe("Overview panel");
  });

  it("wraps around", () => {
    expect(neighbour(3, 2, 1)).toBe(0);
    expect(neighbour(3, 0, -1)).toBe(2);
    expect(neighbour(0, 0, 1)).toBe(-1);
  });
});
