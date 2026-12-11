import { describe, expect, it } from "vitest";
// through the registry first, as the app loads them (methods and analyses import each other)
import "./analyses";
import { leftOutSentence } from "./methodsLeftOut";

const many = (n: number, dir: string) => Array.from({ length: n }, (_, i) => `/${dir}/s${i + 1}.tif`);

describe("Methods on the stacks left out before a run", () => {
  it("says each reason the run recorded, with how many stacks it left out", () => {
    const unreadable = ["/a/broken.tif"];
    const copies = many(45, "b");
    const why = Object.fromEntries([...unreadable.map((p) => [p, "could not be read or measured"]), ...copies.map((p) => [p, "the same stack as another in the run"])]);
    expect(leftOutSentence([...unreadable, ...copies], why)).toBe(
      "46 stacks were left out of the analysis before it ran: 1 could not be read or measured; 45 the same stack as another in the run.",
    );
  });
  it("names one reason once, and adds none for a stack left out by choice", () => {
    expect(leftOutSentence(["/a/x.tif", "/a/y.tif"], { "/a/x.tif": "a label image or mask, not an image to measure", "/a/y.tif": "a label image or mask, not an image to measure" })).toBe(
      "Two stacks (x.tif and y.tif) were left out of the analysis before it ran: a label image or mask, not an image to measure.",
    );
    expect(leftOutSentence(["/a/x.tif"], { "/a/x.tif": "left out by you" })).toBe("One stack (x.tif) was left out of the analysis before it ran.");
    expect(leftOutSentence(["/a/x.tif"])).toBe("One stack (x.tif) was left out of the analysis before it ran.");
  });
  it("counts the stacks without a reason apart from those with one", () => {
    expect(leftOutSentence(["/a/x.tif", "/a/y.tif"], { "/a/x.tif": "could not be read or measured" })).toBe(
      "Two stacks (x.tif and y.tif) were left out of the analysis before it ran: 1 could not be read or measured; 1 by choice.",
    );
  });
});
