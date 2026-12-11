import { describe, expect, it } from "vitest";
import { datasetOf, openedHolding } from "./dataset";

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

describe("the folder the user opened, as a stack's dataset (M5)", () => {
  it("is the newest opened folder holding the stack, however deep, else none", () => {
    const opened = ["/data/Set B", "/data/Set A", "/data/Set A/Days"];
    expect(openedHolding("/data/Set A/Days/14 days/s1.oib", opened)).toBe("/data/Set A");
    expect(openedHolding("/data/Set B/s1.tif", opened)).toBe("/data/Set B");
    // a folder whose name only starts the same is another folder
    expect(openedHolding("/data/Set BB/c/s1.tif", opened)).toBeNull();
    expect(openedHolding("/data/Other/c/s1.tif", [])).toBeNull();
  });

  it("is the opened folder a granted root, never a sub-folder of it", () => {
    expect(datasetOf("/Volumes/usb/Set/Group 01/a.tif", ["/home/me", "/Volumes/usb/Set"], null, ["/Volumes/usb/Set"])).toBe("/Volumes/usb/Set");
    expect(datasetOf("/Volumes/usb/Set/Group 01/a.tif", ["/home/me", "/Volumes/usb/Set"], null)).toBe("/Volumes/usb/Set/Group 01");
  });
});
