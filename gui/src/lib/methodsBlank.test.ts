import { describe, expect, it } from "vitest";
import { methodsParagraph } from "./analyses";
import { blankWarnings } from "@/features/results/board/runFacts";

const group = (name: string, background?: string) => ({ name, ...(background ? { background } : {}), stacks: [{ label: "1", path: `/d/${name}/1.oib` }] });
const run = (groups: object[], surface?: string) => ({
  tool: "depth",
  status: "complete",
  resolved: { channel: 0, ...(surface ? { surface } : {}), groups },
  files_read: { stacks: [], backgrounds: ["/d/GelMA/blank.oib"] },
});

describe("blank subtraction, per condition", () => {
  it("names the conditions that had no blank, in Methods and on the run", () => {
    // Regression (M1): Methods said every condition was blank-subtracted when one had no blank.
    const config = run([group("GelMA", "/d/GelMA/blank.oib"), group("Hybrid")]);
    const text = methodsParagraph(config);
    expect(text).toContain("the condition's blank (no-fluorophore) stack was subtracted as background, except in Hybrid, which had no blank stack and was not background-subtracted");
    expect(blankWarnings(config)).toEqual([{ summary: "1 condition without a blank", detail: "Hybrid: not background-subtracted, unlike the others" }]);
    const two = run([group("GelMA", "/d/GelMA/blank.oib"), group("A"), group("B")]);
    expect(methodsParagraph(two)).toContain("except in A and B, which had no blank stack and were not background-subtracted");
    expect(blankWarnings(two)[0]!.summary).toBe("2 conditions without a blank");
    const domains = { ...config, tool: "domains" };
    expect(methodsParagraph(domains)).toContain("had the mean intensity of its condition's blank stack subtracted, except in Hybrid");
  });

  it("says nothing more when every condition, or none, had a blank", () => {
    const all = run([group("GelMA", "/d/b1.oib"), group("Hybrid", "/d/b2.oib")]);
    expect(methodsParagraph(all)).not.toContain("except in");
    expect(blankWarnings(all)).toEqual([]);
    expect(blankWarnings(run([group("GelMA"), group("Hybrid")]))).toEqual([]);
    expect(blankWarnings(null)).toEqual([]);
  });

  it("states the surface the depth analysis used, the first slice when the record names none", () => {
    expect(methodsParagraph(run([group("GelMA")]))).toContain("taking the first slice as the sample surface");
    expect(methodsParagraph(run([group("GelMA")], "detect"))).toContain("detected locally across the field");
  });
});
