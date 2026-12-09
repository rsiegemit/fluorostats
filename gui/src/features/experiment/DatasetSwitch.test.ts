import { describe, expect, it } from "vitest";
import { fromElsewhere, openDataset } from "./DatasetSwitch";

describe("an experiment from another dataset", () => {
  it("takes the open stack's experiment folder, else the library's folder", () => {
    expect(openDataset("/d/Lab Gel Dextran/ALMA 1%/dextran 1.oib", "/x")).toBe("/d/Lab Gel Dextran");
    expect(openDataset(null, "/d/Gels")).toBe("/d/Gels");
    expect(openDataset(null, null)).toBeNull();
  });

  it("is from elsewhere only when none of its stacks lies in the open dataset", () => {
    const gels = ["/d/Gels/Control/c1.tif", "/d/Gels/Treated/t1.tif"];
    expect(fromElsewhere(gels, "/d/Lab Gel Dextran")).toBe(true);
    expect(fromElsewhere(gels, "/d/Gels")).toBe(false);
    // a folder that only starts with the same letters is another folder
    expect(fromElsewhere(gels, "/d/Gel")).toBe(true);
    expect(fromElsewhere(["C:\\d\\Gels\\c1.tif"], "C:\\d\\Gels")).toBe(false);
    expect(fromElsewhere([], "/d/Gels")).toBe(false);
    expect(fromElsewhere(gels, null)).toBe(false);
  });
});
