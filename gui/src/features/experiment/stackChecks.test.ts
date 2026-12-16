import { describe, expect, it } from "vitest";
import { blankNotes, deeperBlanks, type ConditionStacks, type Imaged } from "./stackChecks";

const imaged = (name: string, slices: number, yx: number, zStep = 1.6): Imaged => ({ name, slices, zStep, yx: [yx, yx] });
const primary = (name: string, slices: number, yx: number) => ({ ...imaged(name, slices, yx), role: "primary" as const });
const extra = (name: string, slices: number, yx: number) => ({ ...imaged(name, slices, yx), role: "aux" as const });

describe("what a depth run will say of its blanks", () => {
  it("names the extra fields of another size, not the primaries, in the injection layout (100-slice blank and primaries, 30-slice 1024² extra fields)", () => {
    const gelatin: ConditionStacks = {
      name: "Gelatin",
      stacks: [primary("deep 1", 100, 512), primary("deep 2", 100, 512), extra("1_1", 30, 1024), extra("1_2", 30, 1024), extra("1_3", 30, 1024)],
      blanks: [imaged("1 no fluo2.oib", 100, 512)],
    };
    expect(blankNotes([gelatin])).toEqual([
      {
        text: "The blank 1 no fluo2.oib of Gelatin is 512 × 512 pixels, unlike its 3 extra fields (1024 × 1024 pixels). Only its level in each slice is subtracted, so the run uses it and says so.",
        items: [],
        tone: "warn",
      },
    ]);
  });

  it("says a blank ends above its stacks, by role with their slice counts", () => {
    const c: ConditionStacks = {
      name: "Lab Gel",
      stacks: [primary("a", 100, 64), primary("b", 100, 64), extra("c", 100, 64)],
      blanks: [imaged("Lab Gel blank 30.tif", 30, 64), imaged("Lab Gel blank.tif", 100, 64)],
    };
    expect(blankNotes([c])).toEqual([
      {
        text: "The blank Lab Gel blank 30.tif of Lab Gel has 30 slices, fewer than its 2 stacks (100 slices) and its extra field (100 slices). Below its last slice, that slice's level will be subtracted; a blank imaged as deep as its stacks measures the background there.",
        items: [],
        tone: "warn",
        short: true,
      },
    ]);
  });

  it("offers each condition's own short blank by count", () => {
    const conditions: ConditionStacks[] = ["A", "B"].map((name) => ({ name, stacks: [{ ...primary(`${name} 1`, 101, 64), zStep: 4.8 }], blanks: [imaged(`${name} blank.tif`, 90, 64, 4.8)] }));
    expect(blankNotes(conditions)[0]!.more).toBe("Show the 2 blanks");
  });

  it("groups blanks shared by a time course's conditions into one note, none within one z-step (one depth, as the run tests), each blank on request", () => {
    const blanks = [1, 2, 3, 4, 5, 6].map((i) => imaged(`no fluoro (${i}).oib`, 100, 64, 4.8));
    const conditions: ConditionStacks[] = ["4h", "12 h", "24 h"].map((name) => ({ name, stacks: [1, 2].map((i) => ({ ...primary(`${name} (${i})`, 102, 64), zStep: 4.8 })), blanks }));
    const notes = blankNotes(conditions);
    expect(notes).toHaveLength(1);
    expect(notes[0]!.text).toBe(
      "6 blanks, shared by 3 conditions, end above 6 stacks, by up to 9.6 µm (2 slices). Below a blank's last slice, that slice's level will be subtracted; blanks imaged as deep as their stacks measure the background there.",
    );
    expect(notes[0]!.tone).toBe("warn");
    expect(notes[0]!.items).toHaveLength(18);
    expect(notes[0]!.more).toBe("Show the 6 blanks in each condition");
    expect(notes[0]!.items[0]).toBe("The blank no fluoro (1).oib of 4h has 100 slices, fewer than its 2 stacks (102 slices).");
    // one slice short is one depth (≤ 1 z-step, depth_contrasts.same_depth): nothing to say
    expect(blankNotes(conditions.map((c) => ({ ...c, stacks: c.stacks.map((s) => ({ ...s, slices: 101 })) })))).toEqual([]);
    // several slices short is a warning still
    const deep = conditions.map((c) => ({ ...c, stacks: c.stacks.map((s) => ({ ...s, slices: 110 })) }));
    expect(blankNotes(deep)[0]!.text).toContain("by up to 48 µm (10 slices)");
    expect(blankNotes(deep)[0]!.tone).toBe("warn");
    // blanks of another size, grouped the same way
    const sized = conditions.map((c) => ({ ...c, stacks: c.stacks.map((s) => ({ ...s, slices: 100, yx: [128, 128] as const })) }));
    expect(blankNotes(sized)).toEqual([
      expect.objectContaining({ text: "6 blanks, shared by 3 conditions, were imaged at another size than 6 stacks. Only a blank's level in each slice is subtracted, so the run uses them and says so.", tone: "warn" }),
    ]);
    // r10: a fourth condition sharing the blanks, whose stacks they cover, still shares them
    const fourth: ConditionStacks = { name: "72 h", stacks: [{ ...primary("72 h (1)", 90, 64), zStep: 4.8 }], blanks };
    expect(blankNotes([...conditions, fourth])[0]!.text).toMatch(/^6 blanks, shared by 4 conditions, end above 6 stacks/);
  });

  it("compares depth in µm, as the run does: a blank with fewer but coarser slices reaches as deep", () => {
    const c: ConditionStacks = { name: "A", stacks: [primary("a", 101, 64)], blanks: [{ ...imaged("b.tif", 51, 64), zStep: 3.2 }] };
    expect(blankNotes([c])).toEqual([]);
  });

  it("offers the deep blanks set aside once the short stacks are left out, for each condition that has one", () => {
    const deep = (name: string, path: string) => ({ ...imaged(name, 100, 512), path });
    const short = (name: string, path: string) => ({ ...imaged(name, 30, 512), path });
    const gel = { id: "g", name: "Gel", stacks: [imaged("deep 1", 100, 512)], blanks: [short("gel no dye 30", "/g30")], setAside: [deep("gel no dye", "/g100")] };
    // a deep blank of another field does not stand in
    const other = { id: "o", name: "Other", stacks: [imaged("deep 2", 100, 512)], blanks: [short("o 30", "/o30")], setAside: [{ ...imaged("o wide", 100, 1024), path: "/o100" }] };
    // blanks as deep as the stacks: nothing to swap
    const fine = { id: "f", name: "Fine", stacks: [imaged("deep 3", 100, 512)], blanks: [deep("f", "/f100")], setAside: [deep("f2", "/f2")] };
    expect(deeperBlanks([gel, other, fine])).toEqual({ blanks: { g: ["/g100"] }, names: ["gel no dye"] });
    expect(deeperBlanks([other, fine, { ...gel, setAside: [] }, { ...gel, stacks: [] }])).toBeNull();
  });

  it("say nothing before the stacks are read, or without a blank", () => {
    expect(blankNotes([{ name: "A", stacks: [], blanks: [imaged("b.tif", 30, 64)] }])).toEqual([]);
    expect(blankNotes([{ name: "A", stacks: [primary("a", 100, 64)], blanks: [] }])).toEqual([]);
  });
});
