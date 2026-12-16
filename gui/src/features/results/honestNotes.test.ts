// What a run says about values that are not what they seem: stains no channel name shows,
// λ beyond the stack, and a run that measured only some of its files.
import { describe, expect, it } from "vitest";
import type { Table } from "@/api/types";
import { censoredNote } from "@/features/commands/commandModel";
import { jobStatusLabel, jobStatusTone } from "@/features/jobs/jobModel";
import { channelFlagWarnings } from "./board/runFacts";
import { stripGroups } from "./summaryModel";

const table = (columns: string[], rows: (string | number | null)[][]): Table => ({ columns, rows, truncated: false });

describe("Live/Dead stacks whose stains no channel name shows", () => {
  it("are said, split by whether they were counted in the statistics", () => {
    const note = "no channel name shows a live or dead dye (channels: DAPI, Alexa Fluor 647); taken by position, so it may be the wrong stain";
    const config = {
      channel_flags: [
        { group: "Day 5", stack: "Day 5 (1)", role: "primary", note },
        { group: "Day 1", stack: "Day 1 (4)", role: "aux", note },
      ],
    };
    expect(channelFlagWarnings(config)).toEqual([
      { summary: "1 stack counted in the statistics has no live or dead stain named", detail: `Day 5 › Day 5 (1): ${note}` },
      { summary: "1 stack left out of the statistics has no live or dead stain named", detail: `Day 1 › Day 1 (4): ${note}` },
    ]);
    // only the dead stain unnamed: the warning names that role, not both
    const dead = "no channel name shows a dead dye (channels: Calcein-AM, Ch2); taken by position, so it may be the wrong stain";
    expect(channelFlagWarnings({ channel_flags: [{ group: "A", stack: "a1", role: "primary", note: dead }] })[0]!.summary).toBe("1 stack counted in the statistics has no dead stain named");
    expect(channelFlagWarnings({})).toEqual([]);
    // a run of single planes counts images (r15 Live/Dead R15-6)
    const flat = { n_slices: { min: 1, max: 1 }, channel_flags: [{ group: "A", stack: "a1", role: "primary", note: dead }] };
    expect(channelFlagWarnings(flat)[0]!.summary).toBe("1 image counted in the statistics has no dead stain named");
    expect(channelFlagWarnings(null)).toEqual([]);
  });
});

describe("λ beyond the stack", () => {
  const t = table(
    ["group", "stack", "role", "lambda_um", "lambda_fit_ok", "lambda_censored", "lambda_bound_um"],
    [
      ["A", "a1", "primary", 40, 1, "", null],
      ["A", "a2", "primary", 44, 1, "", null],
      ["B", "b1", "primary", null, 0, "above", 92],
      ["B", "b2", "primary", null, 0, "above", 88],
      ["B", "b3", "aux", null, 0, "above", 80],
      ["C", "c1", "primary", null, 0, "below", 2],
    ],
  );

  it("is counted per condition as right-censored, with the smallest bound, never from an extra field", () => {
    const [a, b, c] = stripGroups(t, { groupColumn: "group", labelColumn: "stack" }, "lambda_um");
    expect(a!.censoredAbove).toBeUndefined();
    expect([b!.censoredAbove, b!.censorBound, b!.n, b!.nPrimary]).toEqual([2, 88, 0, 2]);
    expect(c!.censoredAbove).toBeUndefined(); // shorter than a step is not censored above
  });

  it("warns a test or trend of λ, naming the conditions", () => {
    const note = censoredNote(t, { group: "group", metrics: ["lambda_um"] });
    expect(note).toMatch(/^In 2 samples \(B\) the penetration constant λ lies beyond the depths sampled: right-censored, not missing\./);
    expect(note).toContain("the AUC is not censored");
    expect(censoredNote(t, { group: "group", metrics: ["auc_normalized"] })).toBeNull();
  });
});

describe("a run that measured only some of its files", () => {
  it("is Incomplete on every screen, not Failed", () => {
    const partial = { status: "failed" as const, record: true, error: "5 of 9 file(s) could not be measured (failures.csv):\nA/b.tif: ValueError" };
    expect(jobStatusLabel(partial)).toBe("Incomplete");
    expect(jobStatusTone(partial)).toBe("warn");
    expect(jobStatusLabel({ ...partial, record: false })).toBe("Failed");
    expect(jobStatusLabel({ status: "failed", error: "boom" })).toBe("Failed");
    expect(jobStatusLabel({ status: "succeeded" })).toBe("Finished");
  });
});
