import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { channelFileProblems } from "./channelFiles";
import type { Draft } from "./draft";

const stack = (id: string, path: string) => ({ id, path, label: null, role: "primary" as const, suggestion: null });
const draft: Draft = {
  folder: null,
  control: null,
  conditions: [
    { id: "a", name: "Ctrl", color: 0, blanks: [], stacks: ["1_C0", "1_C1", "2_C0", "2_C1", "solo"].map((n) => stack(`a${n}`, `/d/Ctrl/Ctrl${n}.tif`)) },
    { id: "b", name: "Drug", color: 1, blanks: [], stacks: ["1_C0", "1_C1"].map((n) => stack(`b${n}`, `/d/Drug/Drug${n}.tif`)) },
  ],
};
// what the server's rule (`plane_sequence.channel_files`) found: two fields of Ctrl, each its files in channel order
const fields = [
  ["/d/Ctrl/Ctrl1_C0.tif", "/d/Ctrl/Ctrl1_C1.tif"],
  ["/d/Ctrl/Ctrl2_C0.tif", "/d/Ctrl/Ctrl2_C1.tif"],
];
// the same, with a field of Drug too
const acrossConditions = [...fields, ["/d/Drug/Drug1_C0.tif", "/d/Drug/Drug1_C1.tif"]];

describe("fields saved one file per channel, as the server found them", () => {
  it("says so beside the condition holding them, with a way to leave out each channel's files", () => {
    const problems = channelFileProblems(draft, fields);
    expect(problems).toHaveLength(1);
    const [p] = problems;
    expect(p).toMatchObject({ conditionId: "a", conditionIds: ["a"], blank: false });
    expect(p!.stackIds).toEqual(["a1_C0", "a1_C1", "a2_C0", "a2_C1"]);
    expect(p!.text).toBe("2 fields are saved as one file per channel (like Ctrl1_C0.tif and Ctrl1_C1.tif), so each channel would be measured as a sample of its own. Leave out the files of the channels not to measure, or export each field as one file holding its channels.");
    expect(p!.channels).toEqual([
      { label: "Leave out files like Ctrl1_C0.tif", stackIds: ["a1_C0", "a2_C0"] },
      { label: "Leave out files like Ctrl1_C1.tif", stackIds: ["a1_C1", "a2_C1"] },
    ]);
    expect(p!.text).not.toMatch(/--|\(\)/); // no command-line flag in the words
  });

  it("is one problem and one button per channel for fields in several conditions, each leaving out that channel in all of them (r21 N14)", () => {
    const problems = channelFileProblems(draft, acrossConditions);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatchObject({ conditionId: "a", conditionIds: ["a"] });
    expect(problems[0]!.text).toMatch(/^3 fields are saved as one file per channel/);
    expect(problems[0]!.channels).toEqual([
      { label: "Leave out files like Ctrl1_C0.tif", stackIds: ["a1_C0", "a2_C0", "b1_C0"] },
      { label: "Leave out files like Ctrl1_C1.tif", stackIds: ["a1_C1", "a2_C1", "b1_C1"] },
    ]);
  });

  it("names the files of a single field, and says nothing when the server found none", () => {
    expect(channelFileProblems(draft, fields.slice(0, 1))[0]!.text).toMatch(/^Ctrl1_C0.tif and Ctrl1_C1.tif are one field saved as one file per channel, so each channel/);
    expect(channelFileProblems(draft, [])).toEqual([]);
  });

  it("keeps no copy of the server's rule", () => {
    const source = readFileSync(resolve(__dirname, "channelFiles.ts"), "utf8");
    expect(source).not.toMatch(/=\s*\/.+\/[dgimsuy]*;/);
  });
});
