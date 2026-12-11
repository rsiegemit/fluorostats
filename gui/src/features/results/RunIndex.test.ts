import { describe, expect, it } from "vitest";
import { folderFact } from "./RunIndex";

describe("an opened run's header", () => {
  it("names its folder under a title its record gives, so two runs of one title are told apart (r10 dextran L9)", () => {
    expect(folderFact("Dye penetration: Gel A vs Gel B", "/d/runs/Run 2")).toBe("Folder Run 2");
    expect(folderFact("Run 2", "/d/runs/Run 2")).toBeNull();
  });
});
