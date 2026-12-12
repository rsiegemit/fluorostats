import { describe, expect, it } from "vitest";
import { CONTROL_SERIES, pickConditionColors } from "@/lib/color";
import { draftColors } from "./draftColors";
import type { Draft } from "./model";

const SERIES = Array.from({ length: 14 }, (_, i) => `#0000${i.toString(16).padStart(2, "0")}`);
const RAMP = ["#000000", "#ffffff"];
const pick = (names: readonly string[], ordered: boolean, control: string | null) => pickConditionColors(names, ordered, control, SERIES, RAMP);
const stack = (path: string) => ({ id: path, path, label: null, role: "primary" as const, suggestion: null });
const draft = (names: string[], control: number | null = null, colors: number[] = []): Draft => ({
  folder: "/d",
  control: control === null ? null : `c${control}`,
  conditions: names.map((name, i) => ({ id: `c${i}`, name, color: colors[i] ?? (i === control ? CONTROL_SERIES : i), blanks: [], stacks: [stack(`/d/${i}.tif`)] })),
});

describe("each condition's colour, as the board and the figures draw it", () => {
  it("is the same pick as conditionColors over the run's conditions, the control in its grey", () => {
    const got = draftColors(draft(["Glass", "A", "B"], 0), pick);
    expect([...got.values()]).toEqual(pick(["Glass", "A", "B"], false, "Glass"));
    expect(got.get("c0")).toBe(SERIES[CONTROL_SERIES]);
  });

  it("puts a dose series along the ramp in dose order, whatever order the conditions are in", () => {
    const got = draftColors(draft(["10 nM", "1 nM", "100 nM"]), pick);
    expect(got.get("c1")).toBe("#000000");
    expect(got.get("c2")).toBe("#ffffff");
  });

  it("keeps a colour with its condition by id when another is removed, and the control's own chosen colour", () => {
    const d = draft(["Glass", "A", "B", "C"], 0);
    const before = draftColors(d, pick);
    const after = draftColors({ ...d, conditions: d.conditions.filter((c) => c.id !== "c3") }, pick);
    expect(after.get("c1")).toBe(before.get("c1"));
    expect(draftColors(draft(["Glass", "A"], 0, [5, 0]), pick, (i) => `own${i}`).get("c0")).toBe("own5");
  });

  it("past twelve conditions gives every one the first colour, their names telling them apart; never repeats one for two conditions of one name", () => {
    const many = Array.from({ length: 13 }, (_, i) => `Gel ${String.fromCharCode(65 + i)}`);
    expect(new Set(draftColors(draft(many), pick).values()).size).toBe(1);
    expect(new Set(draftColors(draft(["X", "X", "Y"]), pick).values()).size).toBe(3);
  });
});
