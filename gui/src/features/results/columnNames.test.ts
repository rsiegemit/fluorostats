import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { RUN_RECORD, toolOfTable } from "@/lib/analyses";
import { TEST_CATALOG } from "@/test/catalog";
import commandColumns from "@/test/commandColumns.json";
import { SCIENTIFIC, tableDecimals, bootstrapPhrase, cellText, columnDecimals, emptyColumns, fileLabel, fileLabels, pickerLabels, quietColumns, sourceText, voxelSourceText } from "./columnNames";
import { numeratorFirst, type Column } from "./tableModel";
import { columnLabel, knownColumn, summaryColumn } from "@/lib/columnLabel";

const col = (name: string, type: Column["type"] = "number", integer = false): Column => ({ index: 0, name, type, integer });

describe("a depth run's profile tables (r13 walk-6 M5)", () => {
  it("name every column in words, in the board's spelling, never the CSV's", () => {
    const columns = ["raw_mean", "bg_subtracted", "normalized", "n_primary_stacks", "bg_subtracted_mean", "bg_subtracted_sem", "normalized_mean", "normalized_sem", "lambda_mean_um", "lambda_sem_um", "n_lambda_ok", "r_squared_mean", "n_partial"];
    const labels = columns.map((c) => columnLabel(c, "depth"));
    expect(labels).toEqual(["Raw mean intensity", "Background-subtracted intensity", "Intensity relative to the surface", "Stacks", "Background-subtracted intensity, mean", "Background-subtracted intensity, SEM", "Intensity relative to the surface, mean", "Intensity relative to the surface, SEM", "λ, mean (µm)", "λ, SEM (µm)", "Accepted λ fits", "Mean R² of accepted fits", "Samples short of the window"]);
    expect(labels.join(" ")).not.toMatch(/Normalized|Lambda|Bg /);
  });
});

describe("a Live/Dead run's counting columns", () => {
  it("name the counting method and its reason in the settings' words, never the library's", () => {
    // one name per method, the measures' own ("Live cells (separate blobs)")
    expect(cellText("cc", col("regime_method", "text"), "viability")).toBe("Separate blobs");
    expect(cellText("maxima", col("count_method_live", "text"), "viability")).toBe("Bright peaks");
    expect(cellText("defaulting to robust CC (SNR 14.8, crowding 0.72)", col("regime_reason", "text"), "viability")).toBe("Separate blobs suit this image: signal-to-noise 14.8, crowding 0.72");
    expect(cellText("low SNR (2.2) — CC is noise-robust", col("count_reason_dead", "text"), "viability")).toBe("Low signal-to-noise (2.2): separate blobs resist noise");
    expect(cellText("clean (SNR 9.0) and crowded (peaks/CC 1.40)", col("regime_reason", "text"), "viability")).toBe("Clean (signal-to-noise 9.0) and crowded (1.40 bright peaks per blob): bright peaks count crowded cells");
    // the engine's reasons as it writes them now read as the earlier ones did
    expect(cellText("connected pieces counted (SNR 14.8, crowding 0.72: neither clean and crowded nor noisy)", col("regime_reason", "text"), "viability")).toBe("Separate blobs suit this image: signal-to-noise 14.8, crowding 0.72");
    expect(cellText("low SNR (2.2): connected pieces counted, which noise does not split", col("count_reason_dead", "text"), "viability")).toBe("Low signal-to-noise (2.2): separate blobs resist noise");
    expect(cellText("clean (SNR 9.0) and crowded (1.40 peaks per piece): intensity peaks counted", col("regime_reason", "text"), "viability")).toBe("Clean (signal-to-noise 9.0) and crowded (1.40 bright peaks per blob): bright peaks count crowded cells");
    expect(cellText("no cells detected", col("count_reason_live", "text"), "viability")).toBe("No cells found");
    expect(cellText("every counting method run", col("count_reason_live", "text"), "viability")).toBe("every counting method run");
  });
});

describe("a table column's decimals", () => {
  it("follow the column's smallest value, so no value reads coarser than the board writes it (r13 walk-6 M6b)", () => {
    const area = col("area_um2");
    const values = [0.143, 2.31, -1.2];
    const d = columnDecimals(values);
    expect(d).toBe(3);
    expect(values.map((v) => cellText(v, area, null, d))).toEqual(["0.143", "2.310", "−1.200"]);
    // 12 h stacks 89.9–91.0 beside a 101: one decimal, never "90"/"91"
    expect([101.2, 89.94, 91.04].map((v) => cellText(v, area, null, columnDecimals([101.2, 89.94, 91.04])))).toEqual(["101.2", "89.9", "91.0"]);
    expect(columnDecimals([12.5, 3.25])).toBe(2);
    expect(columnDecimals([450, 3.25])).toBe(2);
    expect(columnDecimals([450, 125])).toBe(0);
    expect(cellText(45818.2, area, null, 0)).toBe("45,818");
  });

  it("leave a column of tiny or huge values to each its own scientific form", () => {
    expect(columnDecimals([0.00004, 0.00007])).toBeUndefined();
    expect(columnDecimals([2e8, 5])).toBeUndefined();
    expect(columnDecimals([])).toBeUndefined();
    // a column of small values some of them tiny: all in one scientific style, never "6.70×10⁻⁴" beside "0.00157" (r14 walk-6 L25)
    const sem = { name: "normalized_sem", index: 0, type: "number", integer: false } as const;
    const d = tableDecimals([0.00067, 0.00157, 0.0123]);
    expect(d).toBe(SCIENTIFIC);
    expect([0.00067, 0.00157, 0].map((v) => cellText(v, sem, null, d))).toEqual(["6.70×10⁻⁴", "1.57×10⁻³", "0"]);
    // otherwise as before
    expect(tableDecimals([12.5, 3.25])).toBe(2);
    expect(tableDecimals([0.0004, 12])).toBeUndefined();
    expect(cellText(0.00004, col("x"), null, undefined)).toBe(cellText(0.00004, col("x"), null));
  });

  it("give an angle and its spread one decimal in every row, a mean near 0° too (r15 ood N14)", () => {
    const mean = col("texture_orientation_deg_mean");
    const sd = col("texture_orientation_deg_std");
    const dm = tableDecimals([89.99557, 0.001597], mean, "quant2d");
    const ds = tableDecimals([3.986789, 3.701198], sd, "quant2d");
    expect([89.99557, 0.001597].map((v) => cellText(v, mean, "quant2d", dm))).toEqual(["90.0", "0.0"]);
    expect([3.986789, 3.701198].map((v) => cellText(v, sd, "quant2d", ds))).toEqual(["4.0", "3.7"]);
    expect(tableDecimals([4, 4], col("texture_orientation_deg_count"), "quant2d")).toBe(columnDecimals([4, 4]));
    expect(tableDecimals([0.0016, 0.2], col("orientation_deg"), "quant2d")).toBe(1);
  });

  it("keep p values, effect sizes and counts in their own forms", () => {
    expect(cellText(0.0312, col("p"), null, 1)).toBe(cellText(0.0312, col("p"), null));
    expect(cellText(7, col("n", "number", true), null, 2)).toBe("7");
  });
});

describe("a run's tables in words", () => {
  it("names columns as the board does, with their units", () => {
    expect(columnLabel("group_a", "domains")).toBe("First condition");
    expect(columnLabel("cliffs_delta", "domains")).toBe("Cliff's δ");
    // a share is shown in % everywhere, tables as on the board
    expect(columnLabel("volume_fraction", "domains")).toBe("Share of material volume (%)");
    // a name that ends in its own qualifier takes the unit inside it, as the board writes it (r14 walk-3 N12)
    expect(columnLabel("viability_area", "viability")).toBe("Viability (by area, %)");
    expect(cellText(0.0604, col("live_cov_frac"), "viability")).toBe("6.04");
    expect(cellText(null, col("live_cov_frac"), "viability")).toBe("—");
    expect(columnLabel("eq_diameter_um", "domains")).toMatch(/\(µm\)$/);
    // a trend table's columns, and the command's correction in words with its measures counted right
    expect(["order", "n_groups", "statistic", "position"].map((c) => columnLabel(c, null))).toEqual(["Order", "Groups", "Statistic", "Place in the order"]);
    expect(cellText("Benjamini-Hochberg FDR across 1 metrics", col("correction", "text"), null)).toBe("Benjamini–Hochberg FDR across 1 measure");
    expect(cellText("Benjamini-Hochberg FDR across 3 metrics", col("correction", "text"), null)).toBe("Benjamini–Hochberg FDR across 3 measures");
    expect(columnLabel("mystery_thing_px", null)).toBe("Mystery thing (px)");
    // a pooled table's two strata columns say which is which; one test is one, not "1 tests"
    expect(["strata", "n_strata"].map((c) => columnLabel(c, null))).toEqual(["Stratified by", "Strata pooled"]);
    expect(cellText("Benjamini-Hochberg FDR across 1 metric x group-pair tests", col("correction", "text"), null)).toBe("Benjamini–Hochberg FDR across 1 test (measure × condition pair)");
    expect(cellText("Benjamini-Hochberg FDR across 6 stratum x metric x group-pair tests", col("correction", "text"), null)).toBe("Benjamini–Hochberg FDR across 6 tests (stratum × measure × condition pair)");
  });

  it("names a depth run's windows and its correction over them as the board does, never by their file labels", () => {
    expect(cellText("0_100um", col("window", "text"), "depth")).toBe("0–100 µm");
    expect(cellText("12.5_200um", col("window", "text"), "depth")).toBe("12.5–200 µm");
    expect(cellText("full", col("window", "text"), "depth")).toBe("full depth");
    expect(cellText("Benjamini-Hochberg FDR across 18 window x group-pair tests", col("correction", "text"), "depth")).toBe("Benjamini–Hochberg FDR across 18 tests (window × condition pair)");
    expect(cellText("Benjamini-Hochberg FDR across 6 switched-on measure x group-pair tests", col("correction", "text"), null)).toBe("Benjamini–Hochberg FDR across 6 tests (switched-on measure × condition pair)");
    // an analysis's built-in secondary family, as the engine names it (r14 walk-1 N-1)
    expect(cellText("Benjamini-Hochberg FDR across 6 secondary measure x group-pair tests", col("correction", "text"), null)).toBe("Benjamini–Hochberg FDR across 6 tests (secondary measure × condition pair)");
    expect(cellText("Benjamini-Hochberg FDR across 1 secondary measure", col("correction", "text"), null)).toBe("Benjamini–Hochberg FDR across 1 secondary measure");
    // one noun for a pair (r13 corr, r12 L9)
    expect(cellText("Benjamini-Hochberg FDR across 6 group pairs", col("correction", "text"), "depth")).toBe("Benjamini–Hochberg FDR across 6 condition pairs");
  });

  it("names the channel measured as the menus do, counted from 1, whatever the file keeps", () => {
    expect(columnLabel("channel_used", "quant3d")).toBe("Channel measured");
    expect(cellText("1 (Alexa Fluor 488)", col("channel_used", "text"), "quant3d")).toBe("Alexa Fluor 488");
    expect(cellText("1 ()", col("channel_used", "text"), "quant3d")).toBe("Channel 2");
    expect(cellText(0, col("channel_used"), "quant2d")).toBe("Channel 1");
    expect(cellText(null, col("channel_used", "text"), "quant3d")).toBe("—");
  });

  it("prints p and q to two significant figures, δ signed, measures in words and true minus signs", () => {
    expect(cellText(0.6286, col("p"), null)).toBe("0.63");
    expect(cellText(0.09351, col("q"), null)).toBe("0.094");
    expect(cellText(0.0002, col("q"), null)).toBe("0.0002");
    expect(cellText(-0.3333, col("cliffs_delta"), null)).toBe("−0.33");
    expect(cellText(1, col("cliffs_delta"), null)).toBe("+1.00");
    expect(cellText("volume_fraction", col("metric", "text"), "domains")).toBe("Share of material volume");
    expect(cellText(-12.5, col("depth_um"), null)).toBe("−12.5");
    expect(cellText(null, col("p"), null)).toBe("—");
    expect(cellText("Glass", col("group", "text"), null)).toBe("Glass");
  });

  it("names the pickers' columns in the analysis's words, keeping a column it does not know as it is", () => {
    const columns = ["group", "stack", "role", "volume_fraction", "median_enrichment", "my_counts"];
    const labels = pickerLabels(columns, toolOfTable("/runs/R/domains_per_stack.csv", TEST_CATALOG));
    expect(labels).toMatchObject({ group: "Condition", role: "Sample or extra field", volume_fraction: "Share of material volume" });
    expect(labels.median_enrichment).not.toBe("median_enrichment");
    expect(labels).not.toHaveProperty("my_counts");
    // per_file.csv is written by both quant commands: no single analysis's names
    expect(toolOfTable("/r/per_file.csv", TEST_CATALOG)).toBeNull();
    expect(cellText("aux", col("role", "text"), null)).toBe("Extra field");
    expect(cellText("primary", col("role", "text"), null)).toBe("Sample");
  });

  it("names a depth run's per-window columns by measure and window, as the board does", () => {
    expect(pickerLabels(["lambda_um", "auc_normalized_full"], "depth")).toEqual({ lambda_um: "Penetration constant λ (µm)", auc_normalized_full: "Normalised AUC (µm), full depth" });
    expect(cellText("auc_normalized_0_100um", col("metric", "text"), "depth")).toBe("Normalised AUC, 0–100 µm");
  });

  it("finds the columns with no value in any row", () => {
    const columns = [{ ...col("metric", "text"), index: 0 }, { ...col("window", "text"), index: 1 }];
    expect([...emptyColumns(columns, [["a", null], ["b", ""]])]).toEqual([1]);
  });

  it("starts a count of partial samples hidden when it is 0 in every row", () => {
    const columns = [{ ...col("metric", "text"), index: 0 }, { ...col("n_partial", "number", true), index: 1 }];
    expect([...quietColumns(columns, [["a", 0], ["b", 0]])]).toEqual([1]);
    expect([...quietColumns(columns, [["a", 0], ["b", 2]])]).toEqual([]);
  });

  it("starts Sample or extra field hidden when every row is a sample (r13 walk-3 R13-16)", () => {
    const columns = [{ ...col("stack", "text"), index: 0 }, { ...col("role", "text"), index: 1 }];
    expect([...quietColumns(columns, [["a", "primary"], ["b", "primary"]])]).toEqual([1]);
    expect([...quietColumns(columns, [["a", "primary"], ["b", "aux"]])]).toEqual([]);
  });

  it("keeps one why column in Per stack: the consensus reason beside the chooser's starts hidden", () => {
    const every = "every counting method run; the viability is their median";
    const columns = [{ ...col("regime_reason", "text"), index: 0 }, { ...col("count_reason_live", "text"), index: 1 }, { ...col("count_reason_dead", "text"), index: 2 }];
    expect([...quietColumns(columns, [["low SNR (2.1) — CC is noise-robust", every, every]])]).toEqual([1, 2]);
    // a reason of its own stays
    expect([...quietColumns(columns, [["x", "no cells detected", every]])]).toEqual([2]);
    // with no chooser's reason it is the only why column
    expect([...quietColumns(columns.slice(1), [[every, every]])]).toEqual([]);
  });

  it("names the files by what they hold, as the catalog names them", () => {
    const labels = fileLabels(TEST_CATALOG);
    expect(fileLabel(RUN_RECORD)).toBe("Run settings");
    expect(fileLabel("domains_per_domain.csv", labels)).toBe("Per structure");
    expect(fileLabel("objects.csv", labels)).toBe("Per object");
    expect(fileLabel("domains_per_stack.csv", labels)).toBe("Per stack");
    expect(fileLabel("per_file.csv", labels)).toBe("Per stack");
    // a file an analysis of single 2D images writes too: its run calls its samples images (r13 hc L-q)
    expect(fileLabel("per_file.csv", fileLabels(TEST_CATALOG, [], "quant2d"))).toBe("Per image");
    expect(fileLabel("per_file.csv", fileLabels(TEST_CATALOG, [], "quant3d"))).toBe("Per stack");
    expect(fileLabel("domains_group_summary.csv", labels)).toBe("Per condition");
    expect(fileLabel("domains_depth_partition.csv", labels)).toBe("Depth profile");
    expect(fileLabel("contrasts.csv", labels)).toBe("Comparisons");
    expect(fileLabel("depth_profiles_long.csv", labels)).toBe("Depth profile per stack");
    expect(fileLabel("group_depth_summary.csv", labels)).toBe("Depth profile per condition");
    // the omnibus test's table, in the plots folder, is named, never shown as its path
    expect(fileLabel("plots/omnibus.csv", labels)).toBe("Across all conditions");
    // any other table keeps its own name, without the folder it is in
    expect(fileLabel("other.csv", labels)).toBe("other.csv");
    expect(fileLabel("figures/other.csv", labels)).toBe("other.csv");
  });

  it("names every table an analysis writes in words, never by its file name", () => {
    const labels = fileLabels(TEST_CATALOG);
    const files = TEST_CATALOG.flatMap((a) => Object.values(a.outputs));
    expect(files.length).toBeGreaterThan(10);
    for (const f of files) expect(fileLabel(f, labels)).not.toBe(f.split("/").pop());
  });

  it("names a command's tables by its catalog titles, an analysis's words first", () => {
    const commands = [{ outputs: [{ file: "pairwise.csv", title: "Every pair of conditions", analysis: "pairs" }, { file: "contrasts.csv", title: "Other words", analysis: null }] }];
    const labels = fileLabels(TEST_CATALOG, commands);
    expect(fileLabel("pairwise.csv", labels)).toBe("Every pair of conditions");
    expect(fileLabel("contrasts.csv", labels)).toBe("Comparisons");
    expect(fileLabels(undefined, undefined)).toEqual({});
  });
});

describe("every column the table commands write, in words", () => {
  // commandColumns.json is pinned against what stats, power, agreement, join and validate write (tests/test_gui_commands.py)
  const written = Object.entries(commandColumns as Record<string, string[]>).flatMap(([file, cols]) => cols.map((c) => [file, c] as const));
  const snake = /^[a-z0-9]+(_[a-z0-9]+)+$/;

  // a column named in its own table's words (an agreement table's two methods, `numeratorFirst`) has no global name,
  // so a user's own column called a or b keeps its name (r14 paper G1)
  it.each(written)("%s: %s has a dictionary or table name, and no header shows it raw", (file, column) => {
    const cols = (commandColumns as Record<string, string[]>)[file]!;
    const own = numeratorFirst(cols.map((name, index) => ({ index, name, type: "text" as const, integer: false }))).find((c) => c.name === column)?.label;
    const label = own ?? columnLabel(column, null);
    expect(own !== undefined || knownColumn(column)).toBe(true);
    expect(snake.test(label)).toBe(false);
    if (own === undefined) expect(pickerLabels([column], null)[column]).toBe(label);
  });

  it("says the bootstrap's settings, a two-factor source and a confidence level in words", () => {
    expect(bootstrapPhrase({ method: "percentile bootstrap", agg: "median", ci: 0.95, seed: 0, n_boot: 5000 })).toBe("Percentile bootstrap of the median, 5,000 resamples, 95%, seed 0");
    expect(bootstrapPhrase({ method: "percentile bootstrap", ci: 0.95, n_boot: 100 })).toBe("Percentile bootstrap, 100 resamples, 95%");
    expect(bootstrapPhrase({ ci: 0.95 })).toBeNull();
    expect(sourceText("material:day")).toBe("material and day together");
    expect(sourceText("day")).toBe("day");
    expect(cellText("material:day", col("source", "text"), null)).toBe("material and day together");
    expect(cellText(0.95, col("ci"), null)).toBe("95%");
    expect(cellText("f1", col("measure", "text"), null)).toBe("F1 (objects found)");
    expect(columnLabel("ci_low", null)).toBe("95% CI from");
    expect(columnLabel("df", null)).toBe("Degrees of freedom");
    expect(columnLabel("n_gt", null)).toBe("True objects");
    expect(columnLabel("voxel_size_um", null)).toBe("Voxel size (µm)");
  });
});

describe("one name for each column", () => {
  // Regression (L8): the methods and statistics views named columns a second time
  it("is written only in the dictionary: no results view repeats a column's words", () => {
    const dir = join(process.cwd(), "src", "features", "results");
    const words = [...readFileSync(join(process.cwd(), "src", "lib", "columnLabel.ts"), "utf8").matchAll(/^ {2}\w+: "([^"]{12,})",$/gm)].map((m) => m[1]!);
    expect(words.length).toBeGreaterThan(20);
    const files = readdirSync(dir, { recursive: true, encoding: "utf8" }).filter((f) => /\.tsx?$/.test(f) && !/\.test\./.test(f) && !f.endsWith("columnNames.ts"));
    // a view's code, its comments left out (they may quote a name); a name as a string or as JSX text
    const code = (f: string) => readFileSync(join(dir, f), "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "");
    const written = (text: string, w: string) => text.includes(`"${w}"`) || new RegExp(`>\\s*${w.replace(/[()]/g, "\\$&")}\\s*<`).test(text);
    const repeated = files.flatMap((f) => {
      const text = code(f);
      return words.filter((w) => written(text, w)).map((w) => `${f}: ${w}`);
    });
    expect(repeated).toEqual([]);
  });
});

describe("a folder run's tables in the board's words (r8 N5)", () => {
  it("names a condition summary's columns by measure and statistic, a share's in %", () => {
    expect(columnLabel("total_length_um_count", "quant3d")).toBe("Network length, n");
    expect(columnLabel("total_length_um_std", "quant3d")).toBe("Network length, SD (µm)");
    expect(columnLabel("volume_fraction_mean", "quant3d")).toBe("Volume fraction, mean (%)");
    expect(cellText(0.119, col("volume_fraction_mean"), "quant3d")).toBe("11.9");
    expect(cellText(4, col("volume_fraction_count", "number", true), "quant3d")).toBe("4");
    expect(summaryColumn("final_mean", "quant3d")).toBeNull();
  });
  it("says machine values in words", () => {
    expect(voxelSourceText("z:file,y:file,x:file")).toBe("From the file");
    expect(voxelSourceText("z:default,y:file,x:file")).toBe("z: none in the file (1 µm assumed); y/x: from the file");
    expect(cellText("z:user,y:file,x:file", col("voxel_size_source", "text"), "quant3d")).toBe("z: given by you; y/x: from the file");
    expect(cellText("first_slice", col("surface_mode", "text"), "depth")).toBe("First slice");
    // how a score paired each image with its truth
    expect(cellText("stem", col("paired_by", "text"), null)).toBe("By the shared part of their names");
    expect(cellText("position", col("paired_by", "text"), null)).toBe("By order in the folder");
    expect(cellText("name", col("paired_by", "text"), null)).toBe("By name");
    const labels = fileLabels(TEST_CATALOG);
    expect(fileLabel("per_condition.csv", labels)).toBe("Per condition");
    expect(fileLabel("plots/pvalues.csv", labels)).toBe("Comparisons");
    expect(fileLabel("final_with_lumen_final.csv", labels)).toBe("final_with_lumen_final.csv");
  });
});

describe("a depth fit's cells read with their row", () => {
  const row = (r: Record<string, string | number>) => (name: string) => r[name];
  it("say whether the fit was accepted in words, and why not", () => {
    const ok = col("lambda_fit_ok", "number", true);
    expect(cellText(1, ok, "depth", undefined, row({}))).toBe("Yes");
    expect(cellText(0, ok, "depth", undefined, row({ lambda_r_squared: 0.8149 }))).toBe("No: R² 0.81");
    // a fit of no use is 0.00, never -0.00 (r33 real-data W-1); a real negative R² keeps its minus
    expect(cellText(0, ok, "depth", undefined, row({ lambda_r_squared: -8.4e-7 }))).toBe("No: R² 0.00");
    expect(cellText(0, ok, "depth", undefined, row({ lambda_r_squared: -0.31 }))).toBe("No: R² −0.31");
    expect(cellText(0, ok, "depth", undefined, row({ lambda_censored: "above", lambda_bound_um: 475.2 }))).toBe("Beyond the stack (> 475 µm)");
    expect(cellText(0, ok, "depth", undefined, row({}))).toBe("No");
  });
  it("give R² at two decimals, a useless fit 0.00 (r14 ood L7)", () => {
    const r2 = col("lambda_r_squared");
    expect(cellText(-5.36e-8, r2, "depth", undefined, row({}))).toBe("0.00");
    expect(cellText(0.98765, r2, "depth", 3, row({}))).toBe("0.99");
    expect(cellText(-0.25, r2, "depth", undefined, row({}))).toBe("−0.25");
  });
  it("leave a rejected fit's λ blank, and show a censored λ as its bound", () => {
    const lam = col("lambda_um");
    expect(cellText(138.2, lam, "depth", 1, row({ lambda_fit_ok: 0 }))).toBe("");
    expect(cellText(Number.NaN, lam, "depth", 1, row({ lambda_fit_ok: 0, lambda_censored: "above", lambda_bound_um: 475.2 }))).toBe("> 475");
    expect(cellText(81.94, lam, "depth", 1, row({ lambda_fit_ok: 1 }))).toBe("81.9");
  });
  it("say why a pair was not tested in words, never the file's shorthand", () => {
    expect(cellText("n<2", col("reason", "text"), "depth")).toBe("fewer than 2 samples");
    expect(cellText("all values tied", col("reason", "text"), "depth")).toBe("all values tied");
  });
  it("say whether a window was fully imaged as Yes or No", () => {
    const done = col("window_complete_0_200um", "number", true);
    expect([1, 0].map((v) => cellText(v, done, "depth"))).toEqual(["Yes", "No"]);
  });
});

describe("a trend table's statistic column (r15 paper N24)", () => {
  it("gives a Jonckheere–Terpstra J as the count it is beside a ρ at its decimals", () => {
    const row = (test: string) => (name: string) => ({ test })[name];
    const stat = col("statistic");
    expect(cellText(241, stat, null, 3, row("Jonckheere-Terpstra, two-sided (exact permutation, ties included)"))).toBe("241");
    expect(cellText(240.5, stat, null, 3, row("Jonckheere-Terpstra, two-sided (normal approximation, tie-corrected)"))).toBe("240.5");
    expect(cellText(0.913, stat, null, 3, row("Spearman rank correlation, two-sided (exact permutation)"))).toBe("0.913");
  });
});
