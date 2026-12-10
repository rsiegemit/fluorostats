import { describe, expect, it } from "vitest";
import { conditionOf, folderConditions, mixedConditions } from "./folderReads";

const R = "/data/nested";
// Control/{day 1, day 7}/s1, Treated/{day 1, day 7}/s1: the stacks two levels down
const nested = ["Control/day 1/s1.tif", "Control/day 7/s1.tif", "Treated/day 1/s1.tif", "Treated/day 7/s1.tif"].map((p) => `${R}/${p}`);

describe("a folder analysis's conditions, as its command reads them (--condition-from)", () => {
  it("names each file's condition by its folder, the folder above, or its file name", () => {
    expect(conditionOf(nested[0]!, "parent")).toBe("day 1");
    expect(conditionOf(nested[0]!, "grandparent")).toBe("Control");
    expect(conditionOf(`${R}/a/b 2.ome.tif`, "filename")).toBe("b 2");
  });

  it("finds the stacks at every level, and as many conditions as names", () => {
    expect(folderConditions(nested, "parent")).toEqual(["day 1", "day 7"]);
    expect(folderConditions(nested, "grandparent")).toEqual(["Control", "Treated"]);
  });

  it("says which conditions by folder mix stacks from different first folders (Control › day 1 with Treated › day 1)", () => {
    expect(mixedConditions(nested, R, "parent")).toEqual([{ name: "day 1", from: ["Control", "Treated"] }, { name: "day 7", from: ["Control", "Treated"] }]);
    expect(mixedConditions(nested, R, "grandparent")).toEqual([]);
    expect(mixedConditions([`${R}/A/a1.tif`, `${R}/B/b1.tif`], R, "parent")).toEqual([]);
  });
});
