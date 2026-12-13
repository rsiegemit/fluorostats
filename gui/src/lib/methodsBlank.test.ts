import { describe, expect, it } from "vitest";
import { methodsParagraph } from "./analyses";
import { blankWarnings } from "@/features/results/board/runFacts";

const group = (name: string, background?: string) => ({ name, ...(background ? { background } : {}), stacks: [{ label: "1", path: `/d/${name}/1.oib` }] });
const run = (groups: object[], surface?: string) => ({
  tool: "depth",
  status: "complete",
  resolved: { channel: 0, ...(surface ? { surface } : {}), groups },
  files_read: { stacks: [], backgrounds: ["/d/Glass/blank.oib"] },
});

describe("blank subtraction, per condition", () => {
  it("names the conditions that had no blank, in Methods and on the run", () => {
    // Regression (M1): Methods said every condition was blank-subtracted when one had no blank.
    const config = run([group("Glass", "/d/Glass/blank.oib"), group("Hollow")]);
    const text = methodsParagraph(config);
    expect(text).toContain("the condition's blank (no-fluorophore) stack was subtracted as background, except in Hollow, which had no blank stack and was not background-subtracted");
    expect(blankWarnings(config)).toEqual([{ summary: "1 condition without a blank", detail: "Hollow: not background-subtracted, unlike the others" }]);
    const two = run([group("Glass", "/d/Glass/blank.oib"), group("A"), group("B")]);
    expect(methodsParagraph(two)).toContain("except in A and B, which had no blank stack and were not background-subtracted");
    expect(blankWarnings(two)[0]!.summary).toBe("2 conditions without a blank");
    const domains = { ...config, tool: "domains" };
    expect(methodsParagraph(domains)).toContain("had the mean intensity of its condition's blank stack subtracted, except in Hollow");
  });

  it("says nothing more when every condition, or none, had a blank", () => {
    const all = run([group("Glass", "/d/b1.oib"), group("Hollow", "/d/b2.oib")]);
    expect(methodsParagraph(all)).not.toContain("except in");
    // each condition subtracted a blank of its own
    expect(methodsParagraph(all)).toContain("each condition's own blank (no-fluorophore) stack was subtracted");
    expect(blankWarnings(all)).toEqual([]);
    expect(blankWarnings({ ...run([group("Glass"), group("Hollow")]), tool: "domains" })).toEqual([]);
    expect(blankWarnings(null)).toEqual([]);
  });

  it("says that λ without any blank is biased high, on the run and in Methods, never calling the profile background-subtracted", () => {
    const none = { ...run([group("Glass"), group("Hollow")]), files_read: { stacks: [], backgrounds: [] } };
    expect(blankWarnings(none, null, true)).toEqual([{ summary: "No blank: λ is biased high", detail: expect.stringContaining("λ comes out longer than the dye's own") }]);
    const text = methodsParagraph(none);
    expect(text).toContain("without blank subtraction");
    expect(text).toContain("was fitted to each profile to give the penetration constant λ");
    expect(text).not.toContain("background-subtracted profile");
    expect(text).toContain("With no blank subtracted, the profiles keep their background, which flattens the decay, so λ is biased high.");
    expect(methodsParagraph(run([group("Glass", "/d/b.oib")]))).toContain("fitted to each background-subtracted profile");
  });

  it("states the surface the depth analysis used, the first slice when the record names none", () => {
    expect(methodsParagraph(run([group("Glass")]))).toContain("with the first slice taken as the sample surface");
    expect(methodsParagraph(run([group("Glass")], "detect"))).toContain("detected locally across the field");
  });
});
