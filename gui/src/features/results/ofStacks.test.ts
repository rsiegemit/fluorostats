// The fit-quality notices count stacks as Methods does: the samples, extra fields apart (r13 walk-1 L-5).

import { describe, expect, it } from "vitest";
import { ofStacks } from "./DepthSections";

const rows = (samples: number, extras: number) => [...Array.from({ length: samples }, () => ({ aux: false })), ...Array.from({ length: extras }, () => ({ aux: true }))];

describe("ofStacks", () => {
  it("counts the samples, never the extra fields with them", () => {
    expect(ofStacks(rows(3, 0), rows(12, 3))).toBe("3 of 12 stacks");
  });
  it("names extra fields apart when some are among them", () => {
    expect(ofStacks(rows(2, 1), rows(12, 3))).toBe("2 of 12 stacks (and 1 of 3 extra fields)");
    expect(ofStacks(rows(0, 1), rows(1, 1))).toBe("0 of 1 stack (and 1 of 1 extra field)");
  });
});
