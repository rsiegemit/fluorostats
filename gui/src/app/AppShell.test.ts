import { documentName, projectOf } from "./AppShell";

describe("top bar project", () => {
  it("names the stack's experiment and condition folders", () => {
    expect(projectOf("/Users/me/data/Dextran study/ALMA 1.5%/dextran 1_2.oib")).toBe("Dextran study / ALMA 1.5%");
  });
  it("copes with Windows paths and shallow folders", () => {
    expect(projectOf("C:\\data\\Exp\\GelMA\\s1.tif")).toBe("Exp / GelMA");
    expect(projectOf("/Exp/s1.tif")).toBe("Exp");
    expect(projectOf("/s1.tif")).toBe("");
  });
});

describe("top bar document name", () => {
  it("is the open stack's experiment folder, else the library's folder", () => {
    expect(documentName("/data/Marta i Ula Dextran/ALMA 1.5%/dextran 1_2.oib", null)).toBe("Marta i Ula Dextran");
    expect(documentName(null, "/data/Marta i Ula Dextran")).toBe("Marta i Ula Dextran");
    expect(documentName(null, null)).toBe("");
  });
});
