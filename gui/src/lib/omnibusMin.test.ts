import { afterEach, describe, expect, it } from "vitest";
import CATALOG from "@/test/catalog.json";
import { methodsParagraph } from "./analyses";
import { chi2MinSize, exactMaxN, omnibusMinGroups, sdBelowN, takeTestLimits } from "./omnibusMin";
import statsPairs from "./methodsRuns/stats-pairs.json";

const shipped = { omnibus_min_groups: omnibusMinGroups(), exact_max_n: exactMaxN(), chi2_min_size: chi2MinSize(), sd_below_n: sdBelowN() };
afterEach(() => takeTestLimits([{ test_limits: shipped }]));

// a stats run of three groups: its pairs analysis adds the Kruskal–Wallis test
const threeGroups = () => methodsParagraph({ ...statsPairs.config, groups: ["A", "B", "C"] });

describe("the rank tests' limits (cycle lib #2)", () => {
  it("ship as the catalog serves them", () => {
    for (const a of CATALOG) expect(a.test_limits).toEqual(shipped);
  });

  it("are the catalog's once it is read: the stats Methods says the served numbers", () => {
    expect(threeGroups()).toContain(`the χ² approximation only above ${shipped.exact_max_n} values with at least ${shipped.chi2_min_size} in every group`);
    takeTestLimits([{}, { test_limits: { omnibus_min_groups: 4, exact_max_n: 60, chi2_min_size: 6, sd_below_n: 5 } }]);
    expect([omnibusMinGroups(), exactMaxN(), chi2MinSize(), sdBelowN()]).toEqual([4, 60, 6, 5]);
    // three groups are now too few for the test across all of them
    expect(threeGroups()).not.toContain("Kruskal–Wallis");
    expect(methodsParagraph({ ...statsPairs.config, groups: ["A", "B", "C", "D"] })).toContain("only above 60 values with at least 6 in every group");
    // a catalog that serves none keeps what was taken
    takeTestLimits([{}]);
    expect(exactMaxN()).toBe(60);
  });
});
