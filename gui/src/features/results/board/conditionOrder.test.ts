import { describe, expect, it } from "vitest";
import { conditionOrder } from "./runFacts";

describe("a folder analysis's conditions", () => {
  it("are in natural order, as Experiment lists them, not as the table's ASCII sort has them", () => {
    const files = ["/d/GelMA 14D/a.oib", "/d/GelMA 1D/b.oib", "/d/GelMA 7D/c.oib", "/d/GelMA 1D/d.oib"];
    expect(conditionOrder({ condition_from: "parent", files_read: { files } })).toEqual(["GelMA 1D", "GelMA 7D", "GelMA 14D"]);
    expect(conditionOrder({ files_read: { files: ["/d/B/x/1.tif", "/d/A/y/2.tif"] }, condition_from: "grandparent" })).toEqual(["A", "B"]);
    expect(conditionOrder({ files_read: { files: ["/d/s10.ome.tif", "/d/s2.oib"] }, condition_from: "filename" })).toEqual(["s2", "s10"]);
    expect(conditionOrder({ files_read: { files: [3] } })).toEqual([]);
    expect(conditionOrder({})).toEqual([]);
    // a file read through a link is recorded at its target: the table's names still sort naturally
    expect(conditionOrder({ files_read: { files: ["/real/x/a.oib"] } }, ["Day 14", "Day 2"])).toEqual(["Day 2", "Day 14"]);
  });

  it("keep a manifest's own order", () => {
    expect(conditionOrder({ manifest: { groups: [{ name: "B" }, { name: "A" }] }, files_read: { files: ["/d/A/x.tif"] } })).toEqual(["B", "A"]);
  });
});
