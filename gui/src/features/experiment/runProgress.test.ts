import { describe, expect, it } from "vitest";
import { failedReasons, leftReadout, partialRun, readableLog, refusal, runTitle, stackFailures, stackStates, whyFailed } from "./runProgress";
import type { PlannedStack } from "./runPlan";

const stack = (group: string, label: string): PlannedStack => ({ group, label, name: label, path: `/${label}.oib`, color: 0 });
const stacks = [stack("Gelatin", "Gelatin d1"), stack("Gelatin", "Gelatin d2"), stack("Alginate 1%", "Alginate 1% d1"), stack("Alginate 1%", "Alginate 1% d2")];
// report.print_stack_line: two spaces, [group/role] or [group], the label
const log = "Reading the manifest\n  [Gelatin/primary] Gelatin d1\nsome warning\n  [Gelatin/aux] Gelatin d2\n";

describe("the log as read on the Running screen", () => {
  it("names each stack by its label and condition, without the [group/role] tag; other lines stay", () => {
    expect(readableLog(log)).toBe("Reading the manifest\nMeasured Gelatin d1 (Gelatin)\nsome warning\nMeasured Gelatin d2 (Gelatin, extra field)\n");
    expect(readableLog("  [Alginate 1%] Alginate 1% d2\r\n")).toBe("Measured Alginate 1% d2 (Alginate 1%)\n");
    // a plan's or table's count of what it read, in words (r15 Live/Dead Plan log)
    expect(readableLog("13 rows in 2 groups of 'group': Day 1, Day 5")).toBe("13 samples in 2 conditions: Day 1, Day 5");
    expect(readableLog("8 rows in 2 groups of 'day': 1, 2")).toBe("8 samples in 2 groups of “day”: 1, 2");
    // an image scored against its truth, without its raw scores (r14 walk-4)
    expect(readableLog("  [s 1.tif] vs s 1 labels.tif: dice=0.9035, f1=0.9231, precision=0.9474, recall=0.9, mAP=0.6601\n")).toBe("Scored s 1.tif against s 1 labels.tif\n");
    // tagged by its condition, so images of one name in several conditions are told apart (r15 quant walk S11)
    expect(readableLog("  [Level 2] s 1.tif vs s 1 labels.tif: dice=0.9, f1=0.9\n")).toBe("Level 2: scored s 1.tif against s 1 labels.tif\n");
  });

  it("leaves out Python's own warnings from tearing its worker processes down, never the analysis's", () => {
    const teardown =
      "  [Cond 1/primary] c1\n" +
      "/opt/python3.13/multiprocessing/resource_tracker.py:301: UserWarning: resource_tracker: There appear to be 5 leaked semaphore objects to clean up at shutdown: {'/mp-a'}\n" +
      "  warnings.warn(\n" +
      "C:\\Python\\Lib\\multiprocessing\\resource_tracker.py:254: UserWarning: resource_tracker: process died unexpectedly\r\n" +
      "  warnings.warn('resource_tracker: process died unexpectedly, '\n" +
      "/src/fluorostats/cli_measure.py:138: RuntimeWarning: no channel name identifies the green channel\n" +
      "  metrics, vol, mask = measure_loaded_volume(\n";
    // the analysis's own warning stays, as its message: without the code location and the source line under it
    expect(readableLog(teardown)).toBe("Measured c1 (Cond 1)\nWarning: no channel name identifies the green channel\n");
  });

  it("says each warning once, in the app's words, however often the run repeats it", () => {
    const warn = (file: string) =>
      `/src/fluorostats/cli_methods.py:211: RuntimeWarning: ${file}: no y/x calibration found in the file; assuming 1.0 µm per pixel. Check voxel_size_um.\n  arr = iq_io.load_auto(path)\n`;
    expect(readableLog(warn("a.tif") + warn("a.tif") + warn("b.tif") + "Done.")).toBe(
      "Warning: a.tif: no y/x calibration found in the file; assuming 1.0 µm per pixel. Check the pixel size the microscope saved with the file.\n" +
        "Warning: b.tif: no y/x calibration found in the file; assuming 1.0 µm per pixel. Check the pixel size the microscope saved with the file.\n" +
        "Done.",
    );
  });

  it("reads the run's plain note and warning lines, in the app's words, each said once", () => {
    const note = "note: a.tif: no y/x calibration found in the file; assuming 1.0 µm per pixel. Check voxel_size_um.\n";
    const log = note + note + "warning: the stack is saturated in 3 % of voxels\n" + "warning: the stack is saturated in 3 % of voxels\r\n" + "Done.";
    expect(readableLog(log)).toBe(
      "Note: a.tif: no y/x calibration found in the file; assuming 1.0 µm per pixel. Check the pixel size the microscope saved with the file.\n" +
        "Warning: the stack is saturated in 3 % of voxels\n" +
        "Done.",
    );
    // a line that only mentions a note is written as it is
    expect(readableLog("  wrote notes: 3 files")).toBe("  wrote notes: 3 files");
  });

  it("reduces a warning of any category, from any path, to its message", () => {
    const log =
      "/private/tmp/My Data/src/fluorostats/io.py:266: DataNote: labels/s1.tif: no z/y/x calibration found in the file. Check voxel_size_um.\n" +
      "  return read(Path(str(path)))\n" +
      "C:\\Program Files\\lib\\site-packages\\tifffile\\tifffile.py:9: TiffFileError: a page could not be read\n" +
      "    warnings.warn(msg)\n" +
      "Done.";
    expect(readableLog(log)).toBe(
      "Warning: labels/s1.tif: no z/y/x calibration found in the file. Check the pixel size the microscope saved with the file.\n" +
        "Warning: a page could not be read\n" +
        "Done.",
    );
  });
});

describe("each stack's state", () => {
  it("while running: named in the log is measured, the next is measuring, the rest wait", () => {
    expect(stackStates(stacks, log, "running")).toEqual(["measured", "measured", "measuring", "waiting"]);
    expect(stackStates(stacks, "", "queued")).toEqual(["waiting", "waiting", "waiting", "waiting"]);
  });

  it("matches a plain group tag, and ignores summary lines that only start like a stack", () => {
    const viability = "  [Alginate 1%] Alginate 1% d2\r\n  [Gelatin] Gelatin d1: λ = 80 µm\n";
    expect(stackStates(stacks, viability, "running")).toEqual(["measuring", "waiting", "waiting", "measured"]);
  });

  it("after the run: all measured, the one that failed, or not measured once stopped", () => {
    expect(stackStates(stacks, "", "succeeded")).toEqual(["measured", "measured", "measured", "measured"]);
    expect(stackStates(stacks, log, "failed")).toEqual(["measured", "measured", "failed", "notMeasured"]);
    expect(stackStates(stacks, log, "cancelled")).toEqual(["measured", "measured", "notMeasured", "notMeasured"]);
  });

  it("a stack the run named but could not measure failed there, never measured", () => {
    const error = "2 of 4 file(s) could not be measured (failures.csv):\n  Gelatin/Gelatin d2.oib: it is a z-stack\n  Alginate 1%/Alginate 1% d1.oib: x";
    const named = `${log}  [Alginate 1%] Alginate 1% d1\n  [Alginate 1%] Alginate 1% d2\n`;
    expect(stackStates(stacks, named, "failed", error)).toEqual(["measured", "failed", "failed", "measured"]);
    // a file of the same name in another condition is not the one that failed
    expect(stackStates([stack("Other", "Gelatin d2")], "  [Other] Gelatin d2\n", "failed", error)).toEqual(["measured"]);
  });
});

describe("a run in which no stack could be measured", () => {
  // Regression (r29 N37): a refused domains run listed every stack, which the log had named, as Measured
  const error = "Ctrl1.tif: this stack is a mask, not a picture of the material. No stack could be measured: fix the files that fail (re-export a damaged one), or remove them from the manifest.";
  const refused = [stack("Ctrl", "Ctrl1"), stack("Drug", "Drug1")];
  const named = "  [Ctrl/primary] Ctrl1\n  [Drug/primary] Drug1\n";
  it("shows every stack as one that could not be measured, the run's one cause said once and not on every row", () => {
    expect(stackStates(refused, named, "failed", error)).toEqual(["failed", "failed"]);
    expect(stackFailures(refused, error)).toEqual(["", ""]);
    expect(refusal(error)).toBe("this stack is a mask, not a picture of the material");
    expect(refusal("2 of 4 file(s) could not be measured (failures.csv):\n  A/b.oib: x")).toBeNull();
    expect(refusal(null)).toBeNull();
  });
});

describe("a run in which no stack could be measured, for different causes (r29 real-data N37)", () => {
  // `report.all_failed` lists each stack's own cause after the first's when they differ
  const error = "Ctrl1.tif: this stack is a mask. No stack could be measured: fix the files that fail (re-export a damaged one), or remove them from the manifest.\n  Ctrl/Ctrl1.tif: this stack is a mask\n  Drug/Drug1.tif: the measured region is too small: 100 pixels";
  const stacks = [stack("Ctrl", "Ctrl1"), stack("Drug", "Drug1")];
  it("shows each stack's own cause", () => {
    expect(stackFailures(stacks, error)).toEqual(["this stack is a mask", "the measured region is too small: 100 pixels"]);
    expect(stackStates(stacks, "", "failed", error)).toEqual(["failed", "failed"]);
    expect([...failedReasons(error)].map(([file]) => file)).toEqual(["Ctrl/Ctrl1.tif", "Drug/Drug1.tif"]);
  });
});

describe("the files a run could not measure", () => {
  const error = "2 of 4 file(s) could not be measured (failures.csv):\nGelatin/Gelatin d2.oib: it is a z-stack\nAlginate 1%/a.b.tif: x: y";
  it("are read from its error with why, by condition and file", () => {
    expect([...failedReasons(error)]).toEqual([["Gelatin/Gelatin d2.oib", "it is a z-stack"], ["Alginate 1%/a.b.tif", "x: y"]]);
    expect([...failedReasons("No volume files found")]).toEqual([]);
  });
  it("match a stack by its file name, or its label (the file name without its extension)", () => {
    const failed = failedReasons(error);
    expect(whyFailed(failed, "Gelatin", ["Gelatin d2.oib"])).toBe("it is a z-stack");
    expect(whyFailed(failed, "Gelatin", ["Gelatin d2"])).toBe("it is a z-stack");
    expect(whyFailed(failed, "Alginate 1%", ["a.b"])).toBe("x: y");
    expect(whyFailed(failed, "Other", ["Gelatin d2"])).toBeUndefined();
  });
});

describe("the readouts", () => {
  it("say the time left as a number and a unit", () => {
    expect(leftReadout(null)).toBeNull();
    expect(leftReadout(2)).toEqual({ value: "5", unit: "s" });
    expect(leftReadout(-1)).toBeNull(); // overdue: no number, the readout says "Longer than estimated"
    expect(leftReadout(43)).toEqual({ value: "45", unit: "s" });
    expect(leftReadout(150)).toEqual({ value: "3", unit: "min" });
    expect(leftReadout(5400)).toEqual({ value: "1.5", unit: "h" });
  });

  it("title the screen by the run's state", () => {
    const job = (status: "queued" | "running" | "succeeded" | "failed" | "cancelled", done = 0) => ({ status, done, total: 15 });
    expect(runTitle(job("queued"), 15)).toBe("Waiting to measure 15 stacks");
    expect(runTitle(job("running", 6), 15)).toBe("Measuring 15 stacks");
    expect(runTitle(job("succeeded", 15), 15)).toBe("Measured 15 stacks");
    expect(runTitle(job("failed", 3), 15)).toBe("The run stopped with an error");
    expect(runTitle(job("cancelled", 6), 15)).toBe("Stopped after 6 of 15 stacks");
    expect(runTitle({ status: "running", done: 0, total: null }, 0)).toBe("Measuring");
    expect(runTitle({ status: "succeeded", done: 0, total: null }, 0)).toBe("Measured");
    expect(runTitle({ status: "cancelled", done: 0, total: null }, 0)).toBe("Stopped");
    expect(runTitle({ status: "running", done: 0, total: 1 }, 1)).toBe("Measuring 1 stack");
  });

  it("say a run that could not measure one file measured the others, and name the file", () => {
    // Regression (M2): "The run stopped with an error, 0 stacks measured", the reason cut short
    const error = "1 of 17 file(s) could not be measured (failures.csv):\nGelatin 1D/b.oib: ValueError: bad planes";
    const job = { status: "failed" as const, done: 17, total: 17, error, record: true };
    expect(partialRun(job)).toEqual({ failed: 1, of: 17, files: ["Gelatin 1D/b.oib: ValueError: bad planes"] });
    expect(runTitle(job, 0)).toBe("Measured 16 of 17 stacks");
    // no tables written, or another error: a failure as before
    expect(partialRun({ ...job, record: false })).toBeNull();
    expect(partialRun({ ...job, error: "No volume files found" })).toBeNull();
    expect(partialRun({ status: "succeeded" })).toBeNull();
  });
});
