import { describe, expect, it } from "vitest";
import { methodsParagraph } from "./analyses";
import { NO_TESTS, testedOf } from "./methods";

const files = ["/d/A/1.oib", "/d/A/2.oib", "/d/B/3.oib", "/d/B/bad.oib"];
const run = { tool: "quant3d", status: "complete", condition_from: "parent", no_skeleton: true, files_read: { files } };

describe("a run on the experiment's conditions says how they were named", () => {
  const group = (name: string, named_by?: string) => ({ name, ...(named_by ? { named_by } : {}), stacks: [{ path: `/d/${name}_1.oib` }, { path: `/d/${name}_2.oib` }] });
  const on = (groups: object[]) => ({ ...run, conditions: "/x/conditions.json", resolved: { groups } });

  it("by each file's name when every condition was read from the file names (r29 real-data N34)", () => {
    expect(methodsParagraph(on([group("Ctrl", "filename"), group("Drug", "filename")]))).toContain("grouped into conditions by each file's name.");
  });

  it("as the experiment assigned them otherwise", () => {
    expect(methodsParagraph(on([group("Ctrl", "filename"), group("Drug")]))).toContain("grouped into conditions as the experiment assigned them.");
  });
});

describe("a folder run's Methods paragraph", () => {
  it("counts only the stacks measured, and names the ones that could not be read", () => {
    const text = methodsParagraph(run, undefined, null, [{ condition: "B", file: "bad.oib" }]);
    expect(text).toContain("on 3 z-stacks");
    expect(text).toContain("One further file (bad.oib) could not be measured and was left out of the results.");
    expect(methodsParagraph(run)).toContain("on 4 z-stacks");
    expect(methodsParagraph(run)).not.toContain("could not be measured");
    // one file in words of one (r15 quant walk RG1)
    expect(methodsParagraph({ ...run, tool: "quant2d", files_read: { files: ["/d/A/1.png"] } })).toContain("on 1 image,");
  });

  // Regression (r21 N10): a container or a plane folder is listed once per image it holds; the count is of what was measured
  it("counts a stack for each entry the record lists, a container once per series and a plane folder once per stack", () => {
    const series = ["/d/A/c1.ome.tif", "/d/A/c1.ome.tif", "/d/A/c1.ome.tif", "/d/B/c2.ome.tif", "/d/B/c2.ome.tif", "/d/B/c2.ome.tif"];
    expect(methodsParagraph({ ...run, files_read: { files: series } })).toContain("on 6 z-stacks");
    const planes = ["/d/A", "/d/A", "/d/B", "/d/B"];
    expect(methodsParagraph({ ...run, files_read: { files: planes } })).toContain("on 4 z-stacks");
  });

  it("never counts a depth run's skipped stack among its condition's samples", () => {
    const stacks = (name: string, n: number) => Array.from({ length: n }, (_, i) => ({ label: `${name}${i}`, path: `/d/${name}/sample ${i}.tif`, role: "primary" }));
    const depthRun = { tool: "depth", status: "complete", resolved: { channel: 0, groups: [{ name: "A", stacks: stacks("A", 3) }, { name: "B", stacks: stacks("B", 3) }] } };
    const text = methodsParagraph(depthRun, undefined, null, [{ condition: "B", file: "sample 2.tif" }]);
    expect(text).toContain("Conditions: A (n = 3) and B (n = 2).");
    expect(text).toContain("One further file (sample 2.tif) could not be measured and was left out of the results.");
    expect(methodsParagraph(depthRun)).toContain("B (n = 3)");
  });

  it("quotes a condition named by a number, so that it reads as a name, never a count (r12 ood L12)", () => {
    const stacks = (name: string, n: number) => Array.from({ length: n }, (_, i) => ({ label: `${name}-${i}`, path: `/d/${name}/s${i}.tif`, role: "primary" }));
    const groups = [{ name: "4", stacks: stacks("4", 3) }, { name: "12", stacks: stacks("12", 2) }, { name: "Drug 2", stacks: stacks("Drug 2", 2) }];
    const text = methodsParagraph({ tool: "depth", status: "complete", resolved: { channel: 0, groups } });
    expect(text).toContain("Conditions: “4” (n = 3), “12” (n = 2) and Drug 2 (n = 2).");
  });

  it("states the test and correction its comparisons table records, and none when it records none", () => {
    const row = (metric: string) => ({ metric, test: "Mann-Whitney U, two-sided", correction: "Benjamini-Hochberg FDR across all tested rows", p: 0.1 });
    const tested = testedOf([row("volume_fraction"), row("n_components")]);
    const text = methodsParagraph(run, undefined, tested);
    expect(text).toContain("Every pair of conditions was compared with two-sided Mann–Whitney U tests");
    expect(text).toContain("Benjamini–Hochberg false-discovery-rate correction across the 2 tests");
    expect(text).toContain("Cliff's δ");
    expect(methodsParagraph(run, undefined, testedOf([row("volume_fraction")]))).toContain("(a single test, not corrected)");
    expect(methodsParagraph(run)).not.toContain("compared with");
    // a comparisons table read and empty: no test ran, and why, once its conditions are counted
    const none = methodsParagraph(run, undefined, NO_TESTS, [], { conditions: [["A", 2], ["B", 2]] });
    expect(none).toContain("No pair of conditions was tested: the run saved no tests");
    expect(none).not.toContain("compared with");
    expect(methodsParagraph(run, undefined, NO_TESTS)).not.toContain("No pair");
  });

  it("says plainly when an older record names no analysis", () => {
    const text = methodsParagraph({ input_dir: "/d", _environment: { packages: { fluorostats: "0.9.1" } } });
    expect(text).toBe("Images were analysed with fluorostats 0.9.1; the run's record does not name the analysis.");
    expect(text).not.toContain("(Analysis)");
  });
});
