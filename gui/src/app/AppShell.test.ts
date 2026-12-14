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
  it("is the library's folder when no stack's dataset names it", () => {
    expect(documentName("/data/Lab Dextran 2026")).toBe("Lab Dextran 2026");
    expect(documentName(null)).toBe("");
  });
  it("drops the date a folder name ends in, since the date shows beside it", () => {
    expect(documentName("/data/Lab Dextran 19.11.2026")).toBe("Lab Dextran");
  });
});
