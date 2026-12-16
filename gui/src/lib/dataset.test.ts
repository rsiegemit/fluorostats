import { describe, expect, it } from "vitest";
import { openedHolding } from "./dataset";

describe("the folder the user opened, as a stack's dataset (M5)", () => {
  it("is the newest opened folder holding the stack, however deep, else none", () => {
    const opened = ["/data/Set B", "/data/Set A", "/data/Set A/Days"];
    expect(openedHolding("/data/Set A/Days/14 days/s1.oib", opened)).toBe("/data/Set A");
    expect(openedHolding("/data/Set B/s1.tif", opened)).toBe("/data/Set B");
    // a folder whose name only starts the same is another folder
    expect(openedHolding("/data/Set BB/c/s1.tif", opened)).toBeNull();
    expect(openedHolding("/data/Other/c/s1.tif", [])).toBeNull();
  });
});
