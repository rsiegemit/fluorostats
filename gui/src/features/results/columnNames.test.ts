import { describe, expect, it } from "vitest";
import { toolOfTable } from "@/lib/analyses";
import { TEST_CATALOG } from "@/test/catalog";
import { cellText, columnLabel, emptyColumns, fileLabel, pickerLabels } from "./columnNames";
import type { Column } from "./tableModel";

const col = (name: string, type: Column["type"] = "number", integer = false): Column => ({ index: 0, name, type, integer });

describe("a run's tables in words", () => {
  it("names columns as the board does, with their units", () => {
    expect(columnLabel("group_a", "domains")).toBe("First condition");
    expect(columnLabel("cliffs_delta", "domains")).toBe("Cliff's δ");
    // a share is shown in % everywhere, tables as on the board
    expect(columnLabel("volume_fraction", "domains")).toBe("Share of gel volume (%)");
    expect(cellText(0.0604, col("live_cov_frac"), "viability")).toBe("6.04");
    expect(cellText(null, col("live_cov_frac"), "viability")).toBe("—");
    expect(columnLabel("eq_diameter_um", "domains")).toMatch(/\(µm\)$/);
    // a trend table's columns, and the command's correction in words with its measures counted right
    expect(["order", "n_groups", "statistic", "position"].map((c) => columnLabel(c, null))).toEqual(["Order", "Groups", "Statistic", "Place in the order"]);
    expect(cellText("Benjamini-Hochberg FDR across 1 metrics", col("correction", "text"), null)).toBe("Benjamini–Hochberg FDR across 1 measure");
    expect(cellText("Benjamini-Hochberg FDR across 3 metrics", col("correction", "text"), null)).toBe("Benjamini–Hochberg FDR across 3 measures");
    expect(columnLabel("mystery_thing_px", null)).toBe("Mystery thing (px)");
  });

  it("prints p and q to two significant figures, δ signed, measures in words and true minus signs", () => {
    expect(cellText(0.6286, col("p"), null)).toBe("0.63");
    expect(cellText(0.09351, col("q"), null)).toBe("0.094");
    expect(cellText(0.0002, col("q"), null)).toBe("< 0.001");
    expect(cellText(-0.3333, col("cliffs_delta"), null)).toBe("−0.33");
    expect(cellText(1, col("cliffs_delta"), null)).toBe("+1.00");
    expect(cellText("volume_fraction", col("metric", "text"), "domains")).toBe("Share of gel volume");
    expect(cellText(-12.5, col("depth_um"), null)).toBe("−12.5");
    expect(cellText(null, col("p"), null)).toBe("—");
    expect(cellText("GelMA", col("group", "text"), null)).toBe("GelMA");
  });

  it("names the pickers' columns in the analysis's words, keeping a column it does not know as it is", () => {
    const columns = ["group", "stack", "role", "volume_fraction", "median_enrichment", "my_counts"];
    const labels = pickerLabels(columns, toolOfTable("/runs/R/domains_per_stack.csv", TEST_CATALOG));
    expect(labels).toMatchObject({ group: "Condition", role: "Sample or extra field", volume_fraction: "Share of gel volume" });
    expect(labels.median_enrichment).not.toBe("median_enrichment");
    expect(labels).not.toHaveProperty("my_counts");
    // per_file.csv is written by both quant commands: no single analysis's names
    expect(toolOfTable("/r/per_file.csv", TEST_CATALOG)).toBeNull();
    expect(cellText("aux", col("role", "text"), null)).toBe("Extra field");
    expect(cellText("primary", col("role", "text"), null)).toBe("Sample");
  });

  it("names a depth run's per-window columns by measure and window, as the board does", () => {
    expect(pickerLabels(["lambda_um", "auc_normalized_full"], "depth")).toEqual({ lambda_um: "Penetration constant λ (µm)", auc_normalized_full: "Normalised AUC, full depth (µm)" });
    expect(cellText("auc_normalized_0_100um", col("metric", "text"), "depth")).toBe("Normalised AUC, 0–100 µm");
  });

  it("finds the columns with no value in any row", () => {
    const columns = [{ ...col("metric", "text"), index: 0 }, { ...col("window", "text"), index: 1 }];
    expect([...emptyColumns(columns, [["a", null], ["b", ""]])]).toEqual([1]);
  });

  it("names the files by what they hold", () => {
    expect(fileLabel("run_config.json")).toBe("Run settings");
    expect(fileLabel("domains_per_domain.csv")).toBe("Per structure");
    expect(fileLabel("objects.csv")).toBe("Per object");
    expect(fileLabel("domains_per_stack.csv")).toBe("Per stack");
    expect(fileLabel("per_file.csv")).toBe("Per stack");
    expect(fileLabel("domains_group_summary.csv")).toBe("Per condition");
    expect(fileLabel("domains_depth_partition.csv")).toBe("Depth profile");
    expect(fileLabel("contrasts.csv")).toBe("Comparisons");
    expect(fileLabel("depth_profiles_long.csv")).toBe("Depth profile per stack");
    expect(fileLabel("group_depth_summary.csv")).toBe("Depth profile per condition");
    expect(fileLabel("other.csv")).toBe("other.csv");
  });
});
