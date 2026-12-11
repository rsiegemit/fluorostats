import { describe, expect, it } from "vitest";
import { runErrorWords } from "./runErrors";

describe("why a run stopped, in the app's words", () => {
  it("says a file in two conditions by name and condition, with what to do", () => {
    expect(runErrorWords("--conditions /w/jobs/j1/conditions.json: /data/Gel 14D/middle.oib is in both Gel 7D and Hydrogel 14D")).toBe(
      "middle.oib is in two conditions (Gel 7D and Hydrogel 14D). Leave one copy out in Experiment and run again.",
    );
  });

  it("says a file the run did not find by name", () => {
    expect(runErrorWords("--conditions /w/c.json: /data/A/x.tif is not one of the files found to measure")).toBe(
      "x.tif is not among the stacks the run found in its folder. Check it is still there, then run again.",
    );
    expect(runErrorWords("--leave-out /data/A/blank.tif is not one of the files found in /data")).toBe(
      "blank.tif is not among the stacks the run found in its folder. Check it is still there, then run again.",
    );
    expect(runErrorWords("middle.oib is not a stack in Gel")).toBe("middle.oib is not a stack in Gel. Set up the experiment again from that folder.");
  });

  it("never shows an option or a whole path, whatever the refusal", () => {
    const said = runErrorWords("Invalid value for '--input': Directory '/Users/x/data/run 1' does not exist.");
    expect(said).toBe("Directory ‘run 1’ does not exist.");
    expect(runErrorWords("two conditions --conditions /a/b.json: two groups are named 日 1")).toBe("Two conditions are named 日 1: rename one in Experiment and run again.");
    expect(runErrorWords("")).toBe("");
  });
});
