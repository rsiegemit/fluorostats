import { describe, expect, it } from "vitest";
import { fromElsewhere, openDataset } from "./DatasetSwitch";

describe("an experiment from another dataset", () => {
  it("takes the open stack's dataset (the one the window's title names), else the library's folder", () => {
    expect(openDataset("/d/Lab Gel Dextran", "/x", ["/d"])).toBe("/d/Lab Gel Dextran");
    expect(openDataset(null, "/d/Gels", ["/d"])).toBe("/d/Gels");
    expect(openDataset(null, null, ["/d"])).toBeNull();
  });

  it("follows the library to another dataset's folder (Home opening a dataset), not to a folder in or above the stack's", () => {
    expect(openDataset("/d/Cells", "/d/Gel time course", ["/d"])).toBe("/d/Gel time course");
    expect(openDataset("/d/Cells", "/d/Cells/Day 5", ["/d"])).toBe("/d/Cells");
    expect(openDataset("/d/Sets/Cells", "/d/Sets", ["/d"])).toBe("/d/Sets/Cells");
    // a dataset with a name that starts like the stack's is another one
    expect(openDataset("/d/Cells", "/d/Cells 2", ["/d"])).toBe("/d/Cells 2");
  });

  it("never takes a folder with no stacks for the dataset open (a folder of tables)", () => {
    // Regression (r11 R4): opening a folder of tables offered "Start from" it
    expect(openDataset("/d/Cells", "/d/Tables", ["/d"], false)).toBe("/d/Cells");
    expect(openDataset(null, "/d/Tables", ["/d"], false)).toBeNull();
    // the stack's own dataset is open whatever the folder shown holds
    expect(openDataset("/d/Cells", "/d/Cells/Day 5", ["/d"], false)).toBe("/d/Cells");
  });

  it("never offers a folder it may not read", () => {
    expect(openDataset(null, "/x/Gels", ["/d"])).toBeNull();
    expect(openDataset("/Volumes/usb/Set", null, ["/home/me", "/Volumes/usb/Set/Ctrl"])).toBeNull();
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
