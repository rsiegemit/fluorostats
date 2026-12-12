import { describe, expect, it } from "vitest";
import { dataFoldersHeader } from "./dataFolders";

describe("dataFoldersHeader", () => {
  it("holds no newline, so a desktop save may send it as a header (WebKit refuses one)", () => {
    const value = dataFoldersHeader(["/data/Gel study", "/data/Gel study/Group 01", "/data/Größe,a"]);
    expect(value).not.toMatch(/[\r\n]/);
    expect(value.split(",").map(decodeURIComponent)).toEqual(["/data/Gel study", "/data/Gel study/Group 01", "/data/Größe,a"]);
  });
});
