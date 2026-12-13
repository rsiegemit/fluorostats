import { dataNoun } from "./sampleNoun";

// Regression (r15 ood L10): Live/Dead on 2D images said "6 stacks", "The control, 3 stacks"
describe("what a sample is called in an experiment", () => {
  it("is an image when every file read is a single plane, whatever the analysis", () => {
    const flat = new Map([["/d/a.tif", { shape: [4, 1, 64, 64] }], ["/d/b.tif", { shape: [4, 1, 64, 64] }]]);
    expect(dataNoun({ planes: null }, flat)).toBe("image");
    expect(dataNoun({ planes: null }, new Map([...flat, ["/d/c.tif", { shape: [4, 12, 64, 64] }]]))).toBe("stack");
    expect(dataNoun({ planes: null }, new Map())).toBe("stack");
    expect(dataNoun({ planes: "2d" }, new Map())).toBe("image");
  });
});
