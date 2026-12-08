import { stepFor } from "./keys";

describe("stepFor", () => {
  it("steps one plane with arrows and , .", () => {
    expect(stepFor("ArrowDown", false, 5, 10)).toBe(6);
    expect(stepFor(".", false, 5, 10)).toBe(6);
    expect(stepFor("ArrowUp", false, 5, 10)).toBe(4);
    expect(stepFor(",", false, 5, 10)).toBe(4);
  });
  it("steps ten with Shift and clamps at the ends", () => {
    expect(stepFor("ArrowDown", true, 5, 10)).toBe(9);
    expect(stepFor(">", true, 5, 100)).toBe(15);
    expect(stepFor("ArrowUp", true, 5, 10)).toBe(0);
  });
  it("jumps with Home and End", () => {
    expect(stepFor("Home", false, 5, 10)).toBe(0);
    expect(stepFor("End", false, 5, 10)).toBe(9);
  });
  it("ignores other keys", () => expect(stepFor("a", false, 5, 10)).toBeNull());
});
