import { describe, expect, it } from "vitest";
import { firstPresent } from "./commandModel";

describe("a column default the table writes in another case", () => {
  it("is found, as the table writes it, after any exact match", () => {
    expect(firstPresent(["group", "condition"], ["Sample", "Condition", "Area"])).toBe("Condition");
    expect(firstPresent(["group", "condition"], ["condition", "Group"])).toBe("condition");
    expect(firstPresent(["group", 3], ["Area"])).toBeNull();
  });
});
