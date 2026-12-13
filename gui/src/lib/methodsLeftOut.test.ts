import { describe, expect, it } from "vitest";
// through the registry first, as the app loads them (methods and analyses import each other)
import "./analyses";
import { methodsParagraph } from "./analyses";
import { leftOutSentence } from "./methodsLeftOut";
import { conditionsSentence, withTimePoints } from "./methodsConditions";
import { readRecord } from "./record";

const many = (n: number, dir: string) => Array.from({ length: n }, (_, i) => `/${dir}/s${i + 1}.tif`);

describe("Methods on the stacks left out before a run", () => {
  it("says each reason the run recorded, with how many stacks it left out", () => {
    const unreadable = ["/a/broken.tif"];
    const copies = many(45, "b");
    const why = Object.fromEntries([...unreadable.map((p) => [p, "could not be read or measured"]), ...copies.map((p) => [p, "duplicating a stack kept in the run"])]);
    expect(leftOutSentence([...unreadable, ...copies], why)).toBe(
      "46 files were left out of the analysis before it ran: 1 could not be read or measured; 45 duplicating a stack kept in the run.",
    );
  });
  it("names one reason once, and adds none for a stack left out by choice", () => {
    expect(leftOutSentence(["/a/x.tif", "/a/y.tif"], { "/a/x.tif": "a label image or mask, not an image to measure", "/a/y.tif": "a label image or mask, not an image to measure" })).toBe(
      "Two stacks (x.tif and y.tif) were left out of the analysis before it ran: a label image or mask, not an image to measure.",
    );
    expect(leftOutSentence(["/a/x.tif"], { "/a/x.tif": "left out by you" })).toBe("One stack (x.tif) was left out of the analysis before it ran.");
    expect(leftOutSentence(["/a/x.tif"])).toBe("One stack (x.tif) was left out of the analysis before it ran.");
  });
  it("counts the stacks without a reason apart from those with one", () => {
    expect(leftOutSentence(["/a/x.tif", "/a/y.tif"], { "/a/x.tif": "could not be read or measured" })).toBe(
      "Two files (x.tif and y.tif) were left out of the analysis before it ran: 1 could not be read or measured; 1 by choice.",
    );
  });
});

describe("Methods on the files a folder run left out by itself", () => {
  const quant3d = { tool: "quant3d", status: "complete", input_dir: "/d", condition_from: "parent", threshold: "otsu", files_read: { files: ["/d/A/s1.tif", "/d/B/s2.tif"] } };
  it("says the files a folder run left out by itself, never as a setting (r14 corr M-D, H-B)", () => {
    const auto = {
      ...quant3d,
      left_out_auto: [
        { file: "/d/B/empty.png", why: "empty" },
        { file: "/d/A/a.jpg", why: "copy", kept: "/d/A/a.png" },
        { file: "/d/A/b.jpg", why: "copy", kept: "/d/A/b.png" },
        { file: "/d/C/p.png", why: "preview" },
        { file: "/d/C/run/o.png", why: "earlier_output" },
        { file: "/d/x", why: "unknown" },
      ],
    };
    const r = readRecord(auto)!;
    expect(r.autoLeftOut).toHaveLength(5);
    expect(r.autoLeftOut[1]).toEqual({ file: "/d/A/a.jpg", why: "copy", kept: "/d/A/a.png" });
    expect(r.settings.some((s) => s.key === "left_out_auto")).toBe(false);
    const text = methodsParagraph(auto);
    expect(text).toContain("One file (empty.png) of 0 bytes, with nothing to read, was left out.");
    expect(text).toContain("Two pictures (a.jpg and b.jpg) saved again under the same name in another format were left out, so that each picture was measured once, from one copy (a raw or lossless file before a JPEG).");
    expect(text).toContain("One picture (p.png) beside a raw stack was left out as its preview; the raw stacks were measured.");
    expect(text).toContain("One file (o.png) in an earlier run's output folder was left out.");
    expect(methodsParagraph(quant3d)).not.toContain("left out");
  });

  it("names a file the user left out once, as the user's, never again as the run's own (r15 hardcoded G1)", () => {
    const why = { "/d/x/empty.tif": "could not be read: the file is empty (0 bytes)", "/d/x/broken.tif": "could not be read or measured" };
    const config = { ...quant3d, left_out_auto: [{ file: "/d/x/empty.tif", why: "empty" }, { file: "/d/B/other.tif", why: "empty" }], left_out_why: why };
    expect(readRecord(config)!.autoLeftOut).toEqual([{ file: "/d/B/other.tif", why: "empty" }]);
    const text = methodsParagraph(config, undefined, undefined, [], { leftOut: Object.keys(why), leftOutWhy: why });
    expect(text).not.toContain("(empty.tif) of 0 bytes");
    expect(text).toContain("One file (other.tif) of 0 bytes");
    expect(text).toContain("Two files (empty.tif and broken.tif) were left out of the analysis before it ran");
    // files of one name in two conditions are told apart by their folder (r15 paper RG1)
    const twins = { ...quant3d, left_out_auto: [{ file: "/d/A/zero.tif", why: "empty" }, { file: "/d/B/zero.tif", why: "empty" }] };
    expect(methodsParagraph(twins)).toContain("Two files (A/zero.tif and B/zero.tif) of 0 bytes");
    const empty = { "/d/A/zero.tif": "could not be read: the file is empty (0 bytes)", "/d/B/zero.tif": "could not be read: the file is empty (0 bytes)" };
    const left = methodsParagraph({ ...twins, left_out_why: empty }, undefined, undefined, [], { leftOut: Object.keys(empty), leftOutWhy: empty });
    expect(left).not.toContain("of 0 bytes, with nothing to read");
    expect(left).toContain("Two files (A/zero.tif and B/zero.tif) were left out of the analysis before it ran: could not be read: the file is empty (0 bytes).");
    expect(left).not.toContain("/d/");
    const jobOnly = { ...quant3d, left_out_auto: [{ file: "/d/x/empty.tif", why: "empty" }] };
    expect(methodsParagraph(jobOnly, undefined, undefined, [], { leftOut: ["/d/x/empty.tif"] })).not.toContain("of 0 bytes");
  });
});

describe("Methods on a time-lapse counted by time point (r14 corr M-C)", () => {
  it("gives each condition's n as its files and time points, never as samples", () => {
    const conditions = [{ name: "A", primary: 2, aux: 0, background: [] }, { name: "B", primary: 2, aux: 0, background: [] }];
    const counted = withTimePoints(conditions, { counted: [["A", 10], ["B", 10]], countedFiles: [["A", 2], ["B", 2]] });
    expect(conditionsSentence(counted, false)).toBe("Conditions: A (n = 2 files, 10 time points) and B (n = 2 files, 10 time points).");
    expect(withTimePoints(conditions, { counted: [["A", 10]] })).toBe(conditions);
    expect(conditionsSentence(conditions, false)).toBe("Conditions: A (n = 2) and B (n = 2).");
  });

  it("quotes a name holding brackets or commas, so its own count is never read as the run's (r14 ood L14)", () => {
    const odd = [{ name: "Contrôle (n=3)", primary: 3, aux: 0, background: [] }, { name: "batch.1", primary: 3, aux: 0, background: [] }];
    expect(conditionsSentence(odd, false)).toBe("Conditions: “Contrôle (n=3)” (n = 3) and batch.1 (n = 3).");
  });
});
