import { bareValue, tickText } from "./dotScales";

describe("the dot chart's numbers", () => {
  it("leave the unit to the panel's head: no × or % on a tick or beside a mean", () => {
    expect(tickText(1.8, "fold", 1)).toBe("1.8");
    expect(tickText(0.4, "percent", 0)).toBe("40");
    expect(tickText(-200, "number", 0)).toBe("−200");
    expect(bareValue(1.834, "fold")).toBe("1.83");
    expect(bareValue(0.211, "percent")).toBe("21.1");
  });
});
