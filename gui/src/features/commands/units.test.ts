import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { orderedSeries, trendOrder } from "./commandModel";
import { quantitiesIn } from "./quantities";

// The series the command line's natural_order.py orders alike (tests/test_natural_order.py): one unit table for both.
const cases = JSON.parse(readFileSync(resolve(__dirname, "../../../../tests/units_cases.json"), "utf8")) as { series: string[][]; labels: string[] };

describe("the shared unit table", () => {
  it.each(cases.series.map((s) => [s.join(" < "), s] as const))("orders %s as the command line does", (_, series) => {
    expect(trendOrder([...series].reverse(), null)).toEqual(series);
    expect(trendOrder([...series].sort(), null)).toEqual(series);
  });
  it("reads a label's number as no quantity, as the command line does", () => {
    for (const name of cases.labels) expect([name, quantitiesIn(name)]).toEqual([name, []]);
  });
});

describe("a series named with decimals after a word", () => {
  it("is a dose series, its base material first", () => {
    const groups = ["ALMA 0.5", "ALMA 1.0", "ALMA 1.5", "GelMA"];
    expect(trendOrder(groups, null)).toEqual(["GelMA", "ALMA 0.5", "ALMA 1.0", "ALMA 1.5"]);
    expect(orderedSeries(groups, null)).toEqual(["GelMA", "ALMA 0.5", "ALMA 1.0", "ALMA 1.5"]);
  });

  it("never takes a whole label number for a dose", () => {
    expect(orderedSeries(["Cond 1", "Cond 2", "Cond 3"], null)).toBeNull();
  });
});
