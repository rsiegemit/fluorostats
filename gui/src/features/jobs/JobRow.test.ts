import { rowTitle } from "./JobRow";

describe("a run's title in the Runs list", () => {
  it("is cut in its middle, keeping the setting that tells a sweep's runs apart", () => {
    expect(rowTitle("Short run")).toBe("Short run");
    const long = rowTitle("A very long dataset name for testing — Live/Dead viability · Sensitivity 1.3");
    expect(long.endsWith("· Sensitivity 1.3")).toBe(true);
    expect(long.length).toBeLessThanOrEqual(40);
    expect(long).toContain("…");
  });
});
