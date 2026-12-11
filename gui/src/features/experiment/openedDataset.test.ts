import { describe, expect, it } from "vitest";
import { openedDataset } from "./StartPanel";

describe("the dataset open in the window, offered as the whole experiment", () => {
  it("holds the stack's folder a few levels down, and is never a library root", () => {
    expect(openedDataset("/d/Set", "/d/Set/rep 1/Drug X", ["/d"])).toBe("/d/Set");
    expect(openedDataset("/d/Set/", "/d/Set/A", [])).toBe("/d/Set/");
    expect(openedDataset("/d", "/d/Set/A", ["/d"])).toBeNull();
    expect(openedDataset("/d/Set", "/d/Set", [])).toBeNull();
    expect(openedDataset("/d/Set", "/d/Other/A", [])).toBeNull();
    expect(openedDataset("/d/Set", "/d/Set/a/b/c/d", [])).toBeNull();
    expect(openedDataset(null, "/d/Set/A", [])).toBeNull();
    expect(openedDataset("/d/Set", null, [])).toBeNull();
  });
});
