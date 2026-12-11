import { documentName, projectOf } from "./AppShell";

describe("top bar project", () => {
  it("names the stack's experiment and condition folders", () => {
    expect(projectOf("/Users/me/data/Dextran study/Agar 1.5%/dextran 1_2.oib")).toBe("Dextran study / Agar 1.5%");
  });
  it("copes with Windows paths and shallow folders", () => {
    expect(projectOf("C:\\data\\Exp\\Glass\\s1.tif")).toBe("Exp / Glass");
    expect(projectOf("/Exp/s1.tif")).toBe("Exp");
    expect(projectOf("/s1.tif")).toBe("");
  });
});

describe("top bar document name", () => {
  it("is the open stack's experiment folder, else the library's folder", () => {
    expect(documentName("/data/Lab Dextran 2026/Agar 1.5%/dextran 1_2.oib", null)).toBe("Lab Dextran 2026");
    expect(documentName(null, "/data/Lab Dextran 2026")).toBe("Lab Dextran 2026");
    expect(documentName(null, null)).toBe("");
    expect(documentName("/Exp/s1.tif", null)).toBe("Exp");
  });
  it("is the stack's own folder when the folder above it is a library root", () => {
    expect(documentName("/home/Downloads/Day study/Day 1 (1).oib", null, ["/home/Downloads"])).toBe("Day study");
  });
  it("is the folder the user opened, never one of its sub-folders, though the app made it a root (M5)", () => {
    const roots = ["/home/me", "/Volumes/usb/Set 12"];
    expect(documentName("/Volumes/usb/Set 12/Group 01/a.tif", null, roots, null, ["/Volumes/usb/Set 12"])).toBe("Set 12");
    // a stack opened on its own: its folder, the only one the app may read
    expect(documentName("/Volumes/usb/Other/Ctrl/a.tif", null, [...roots, "/Volumes/usb/Other/Ctrl"], null, ["/Volumes/usb/Other/Ctrl"])).toBe("Ctrl");
  });
  it("drops the date a folder name ends in, since the date shows beside it", () => {
    expect(documentName("/data/Lab Dextran 19.11.2026/Agar 1%/dextran 1.oib", null)).toBe("Lab Dextran");
    expect(documentName(null, "/data/Lab Dextran 19.11.2026")).toBe("Lab Dextran");
  });
});
