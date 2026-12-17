import { describe, expect, it } from "vitest";
import { exampleValues } from "./sweepModel";

const NUMBER = { kind: "number", min: 0, max: 100, step: 1, default: 0 } as const;
const COUNT = { ...NUMBER, kind: "integer" } as const;

// review r44 RP-1: Repeat suggested "e.g. 0, 0, 0" for a setting held at 0
describe("the values Repeat suggests for a setting", () => {
  it("are about 0.8, 1 and 1.3 times the value the run used", () => {
    expect(exampleValues(1.5, NUMBER)).toEqual([1.2, 1.5, 1.95]);
    expect(exampleValues(10)).toEqual([8, 10, 13]);
  });

  it("for a count are half, the same and twice it, or its neighbours where that does not give three different ones", () => {
    expect(exampleValues(64, COUNT)).toEqual([32, 64, 128]);
    expect(exampleValues(1, COUNT)).toEqual([1, 2, 3]);
    expect(exampleValues(3, COUNT)).toEqual([2, 3, 6]);
  });

  it("are a quarter, half and three quarters of the setting's range, rounded to its step, when it was 0 or is not known", () => {
    expect(exampleValues(0, NUMBER)).toEqual([25, 50, 75]);
    expect(exampleValues(0, { kind: "number", min: 0, max: 50, step: 0.5, default: 0 })).toEqual([12.5, 25, 37.5]);
    expect(exampleValues(null, { ...NUMBER, max: 10 })).toEqual([3, 5, 8]);
    // never 0 itself, however small the range
    expect(exampleValues(0, { ...COUNT, max: 2 })).toEqual([1, 2]);
  });

  it("are 1, 2, 3 where the setting has no range to take them from", () => {
    expect(exampleValues(0)).toEqual([1, 2, 3]);
    expect(exampleValues(null, { kind: "number", min: 0, max: null, step: null, default: 0 })).toEqual([1, 2, 3]);
  });
});
