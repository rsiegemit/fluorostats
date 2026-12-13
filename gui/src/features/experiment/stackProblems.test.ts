import { describe, expect, it } from "vitest";
import type { MappedProblem } from "./problems";
import { unreadableIds } from "./runReadiness";
import { stackProblems } from "./useExperiment";

const problem = (p: Partial<MappedProblem>): MappedProblem => ({ text: "", conditionId: "c1", conditionIds: ["c1"], stackIds: [], blank: false, ...p });

describe("files of a moved folder (r14 walk-3 R14-2)", () => {
  const missing = problem({ text: "3 files are missing", stackIds: ["s1", "s2", "s3"], missing: ["/d/a", "/d/b", "/d/c"] });

  it("are said once, as missing: never again as files that cannot be read, nor counted as such", () => {
    const unreadable = problem({ text: "Nothing in Day 1 can be measured", stackIds: ["s1", "s2", "s3"], unreadable: true, whole: true });
    const kept = stackProblems([missing], [unreadable]);
    expect(kept).toEqual([]);
    expect(unreadableIds([missing, ...kept])).toEqual([]);
  });

  it("keep a file that cannot be read for another reason beside them", () => {
    const corrupt = problem({ text: "x.tif cannot be read", stackIds: ["s4"], unreadable: true });
    expect(stackProblems([missing], [corrupt])).toEqual([corrupt]);
  });
});
