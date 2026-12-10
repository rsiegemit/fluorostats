import { describe, expect, it } from "vitest";
import { datasetOf } from "./dataset";

describe("the dataset a stack belongs to", () => {
  it("is the folder of condition folders it sits in", () => {
    expect(datasetOf("/data/Gels/Control/c1.tif", ["/data"], null)).toBe("/data/Gels");
  });

  it("is the stack's own folder when the folder above it is a library root, never the root with its unrelated stacks", () => {
    expect(datasetOf("/home/Downloads/Day study/Day 1 (1).oib", ["/home/Downloads"], null)).toBe("/home/Downloads/Day study");
    expect(datasetOf("/home/Downloads/Day study/Day 1 (1).oib", ["/home/Downloads/"], null)).toBe("/home/Downloads/Day study");
  });

  it("is the stack's own folder when that folder is flat, its conditions in the file names", () => {
    const siblings = ["/home/Day study/Day 1 (1).oib", "/home/Day study/Day 1 (2).oib", "/home/Day study/Day 5 (1).oib", "/home/Day study/Day 5 (2).oib"];
    expect(datasetOf(siblings[0]!, ["/"], siblings)).toBe("/home/Day study");
    expect(datasetOf("/home/Gels/A/a1.tif", ["/"], ["/home/Gels/A/a1.tif", "/home/Gels/A/a2.tif"])).toBe("/home/Gels");
  });

  it("is the stack's own folder when the folder above lies outside every root", () => {
    expect(datasetOf("/data/Gels/c1.tif", ["/data/Gels"], null)).toBe("/data/Gels");
  });
});
