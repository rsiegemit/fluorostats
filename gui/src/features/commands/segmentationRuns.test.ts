import { describe, expect, it } from "vitest";
import type { Job } from "@/api/types";
import { runChoiceHelp, segmentationRuns } from "./FileSetting";

const job = (over: Partial<Job>): Job => ({ id: over.output_dir ?? "j", kind: "quant2d", status: "succeeded", source: "/d/a", labels: true, created: 1, output_dir: "/r/x", ...over }) as Job;

describe("the runs a score can be compared with", () => {
  it("offers only runs of the same kind of analysis as the run scored, those on the same images first", () => {
    const jobs = [job({ output_dir: "/r/scored", kind: "quant3d", source: "/d/3d" }), job({ output_dir: "/r/same", kind: "quant3d", source: "/d/3d" }), job({ output_dir: "/r/2d", kind: "quant2d", source: "/d/2d" }), job({ output_dir: "/r/other3d", kind: "quant3d", source: "/d/b" })];
    const runs = segmentationRuns(jobs, ["quant2d", "quant3d"], "/r/scored");
    expect(runs.same.map((j) => j.output_dir)).toEqual(["/r/same"]);
    expect(runs.other.map((j) => j.output_dir)).toEqual(["/r/other3d"]);
  });

  it("says what is missing in words that fit the run on screen", () => {
    expect(runChoiceHelp(0, 0)).toBe("No other run of these images saved its objects as label images yet: run the analysis again with “Save the objects as label images” on (under More settings) to compare with it.");
    expect(runChoiceHelp(2, 0)).toMatch(/^None of these runs saved its objects/);
    expect(runChoiceHelp(2, 1)).toMatch(/^Another run of this app/);
  });
});
