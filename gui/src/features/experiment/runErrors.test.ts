import { describe, expect, it } from "vitest";
import { failureWords, runErrorWords } from "./runErrors";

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

  it("says a manifest's files that are gone as how many and their folder's name, never its clauses or paths (r13 walk-2 M1)", () => {
    const error = [
      "invalid depth manifest:",
      "- group 'A': background /private/tmp/w/Gel copy/A blank.oib does not exist",
      "- group 'A': stack /private/tmp/w/Gel copy/A/a 1.oib does not exist",
      "- group 'B': stack /private/tmp/w/Gel copy/B/b 1.oib does not exist",
    ].join("\n");
    expect(runErrorWords(error)).toBe("3 files the run needs are no longer in “Gel copy”: the folder was moved or renamed.");
    expect(runErrorWords("invalid domains manifest:\n- group 'A': stack /d/a.tif does not exist")).toBe("1 file the run needs is no longer in “d”: the folder was moved or renamed.");
    // any other problem, plainly and with names only
    expect(runErrorWords("invalid viability manifest:\n- group 'A' has no stacks\n- group 'B': stack /d/x/b.tif does not exist")).toBe(
      "1 file the run needs is no longer in “x”: the folder was moved or renamed. group 'A' has no stacks.",
    );
  });

  it("never shows an option or a whole path, whatever the refusal", () => {
    const said = runErrorWords("Invalid value for '--input': Directory '/Users/x/data/run 1' does not exist.");
    expect(said).toBe("Directory ‘run 1’ does not exist.");
    expect(runErrorWords("two conditions --conditions /a/b.json: two groups are named 日 1")).toBe("Two conditions are named 日 1: rename one in Experiment and run again.");
    expect(runErrorWords("")).toBe("");
  });

  const NUCLEAR =
    "no channel name identifies the dead channel among ['DAPI', 'Alexa Fluor 647'], and the channel left by position (DAPI) is a nuclear stain or transmitted light, not a dead dye; set dead_channel to choose it";

  it("says Live/Dead's channel refusal in words: no Python list, no setting's key, and where to choose", () => {
    const said = runErrorWords(NUCLEAR);
    expect(said).toBe(
      "No channel name shows a dead dye, and the channel left, DAPI, is a nuclear stain or transmitted light, which marks every cell or none: choose the dead channel in the settings, or leave the stack out.",
    );
    expect(said).not.toMatch(/\[|'|_channel/);
  });

  it("says each file a run could not measure by its condition and name, the why in words", () => {
    expect(failureWords(`  Day 5/Sample A (1).oib: ${NUCLEAR}`)).toBe(
      "Day 5/Sample A (1).oib: No channel name shows a dead dye, and the channel left, DAPI, is a nuclear stain or transmitted light, which marks every cell or none: choose the dead channel in the settings, or leave the stack out.",
    );
    // any other list of names reads as the names
    expect(failureWords("A/x.tif: channel names [\"Hoechst's\", 'カルセイン'] are not known")).toBe("A/x.tif: channel names Hoechst's, カルセイン are not known");
  });
});
