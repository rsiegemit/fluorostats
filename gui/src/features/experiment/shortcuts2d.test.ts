import { describe, expect, it } from "vitest";
import type { Imaging, Param } from "@/api/types";
import { SHORTCUTS_2D, carriedShortcuts, samplesNoun, shortcutSettings, shortcutsUnavailable, shortcutsWaiting, withShortcuts, withoutFlatShortcuts } from "./shortcuts2d";

// Regression (r14 paper L4): Set up the experiment carried Explore's shortcuts left off, which then read as the user's choice
describe("Explore's settings carried to Experiment", () => {
  it("carry the 2D shortcuts only when switched on", () => {
    expect(carriedShortcuts({ threshold: "otsu", [SHORTCUTS_2D]: false })).toEqual({ threshold: "otsu" });
    expect(carriedShortcuts({ threshold: "otsu" })).toEqual({ threshold: "otsu" });
    expect(carriedShortcuts({ threshold: "otsu", [SHORTCUTS_2D]: true })).toEqual({ threshold: "otsu", [SHORTCUTS_2D]: true });
  });

  it("are not offered in Explore on a single plane (r15 quant walk S14)", () => {
    const analysis = { id: "viability", params: [{ name: SHORTCUTS_2D } as Param, { name: "channel" } as Param] };
    expect(withoutFlatShortcuts(analysis, 1).params.map((p) => p.name)).toEqual(["channel"]);
    expect(withoutFlatShortcuts(analysis, 12)).toBe(analysis);
    expect(withoutFlatShortcuts(analysis, undefined)).toBe(analysis);
  });
});

const PARAM = { name: SHORTCUTS_2D, label: "Compare 2D shortcuts with 3D", help: "", kind: "boolean", default: false } as Param;
const imaged = (slices: number): Imaging => ({ shape: [2, slices, 64, 64], voxel_um: [1, 1, 1], calibrated: true, channels: [], constant: null });

describe("the 2D shortcuts compared with 3D (r12 paper L4)", () => {
  const stacks = new Map([
    ["/d/a.tif", imaged(30)],
    ["/d/b.tif", imaged(12)],
  ]);

  it("are on for stacks that all have several slices", () => {
    expect(withShortcuts({ x: 1 }, [PARAM], undefined, ["/d/a.tif", "/d/b.tif"], stacks)).toEqual({ x: 1, [SHORTCUTS_2D]: true });
  });

  it("stay as they are for a single plane, a stack not read yet, an analysis without them, or the user's choice", () => {
    const plane = new Map([...stacks, ["/d/c.tif", imaged(1)]]);
    expect(withShortcuts({}, [PARAM], undefined, ["/d/a.tif", "/d/c.tif"], plane)).toEqual({});
    expect(withShortcuts({}, [PARAM], undefined, ["/d/a.tif", "/d/new.tif"], stacks)).toEqual({});
    expect(withShortcuts({}, [PARAM], undefined, [], stacks)).toEqual({});
    expect(withShortcuts({}, [], undefined, ["/d/a.tif"], stacks)).toEqual({});
    expect(withShortcuts({ [SHORTCUTS_2D]: false }, [PARAM], { [SHORTCUTS_2D]: false }, ["/d/a.tif"], stacks)).toEqual({ [SHORTCUTS_2D]: false });
  });

  it("cannot be switched on when every image is a single plane, and are sent off then (r14 walk-3 R14-4)", () => {
    const planes = new Map([
      ["/d/p.tif", imaged(1)],
      ["/d/q.tif", imaged(1)],
    ]);
    const all = new Map([...stacks, ...planes]);
    expect(shortcutsUnavailable([PARAM], ["/d/p.tif", "/d/q.tif"], planes)).toMatch(/^Needs z-stacks/);
    expect(shortcutSettings({ [SHORTCUTS_2D]: true }, [PARAM], { [SHORTCUTS_2D]: true }, ["/d/p.tif", "/d/q.tif"], planes)).toEqual({ [SHORTCUTS_2D]: false });
    // a stack with depth among them, an image not read yet, or an analysis without the setting: offered as before
    expect(shortcutsUnavailable([PARAM], ["/d/p.tif", "/d/a.tif"], all)).toBeNull();
    expect(shortcutsUnavailable([PARAM], ["/d/p.tif", "/d/new.tif"], all)).toBeNull();
    expect(shortcutsUnavailable([], ["/d/p.tif"], all)).toBeNull();
    expect(shortcutSettings({}, [PARAM], undefined, ["/d/a.tif"], stacks)).toEqual({ [SHORTCUTS_2D]: true });
  });
});

describe("what an experiment's samples are called (r15 Live/Dead R15-6)", () => {
  it("is images when every one is a single plane, or for an analysis of 2D images", () => {
    const of = (slices: number) => ({ shape: [2, slices, 8, 8] }) as unknown as Imaging;
    const flat = new Map([["/d/a.tif", of(1)], ["/d/b.tif", of(1)]]);
    expect(samplesNoun({ planes: null }, ["/d/a.tif", "/d/b.tif"], flat)).toBe("image");
    expect(samplesNoun({ planes: null }, ["/d/a.tif", "/d/c.tif"], new Map([...flat, ["/d/c.tif", of(5)]]))).toBe("stack");
    expect(samplesNoun({ planes: "2d" }, [], new Map())).toBe("image");
    expect(samplesNoun({ planes: "3d" }, [], new Map())).toBe("stack");
  });
});

// review r1b L10: the empty Experiment showed the shortcuts off while Explore showed them on for its stack
describe("the 2D shortcuts before the experiment has stacks", () => {
  it("are said to be set from the stacks, unless chosen or carried on from Explore", () => {
    expect(shortcutsWaiting([PARAM], [], {}, undefined)).toBe("Set from the stacks once they are added.");
    expect(shortcutsWaiting([PARAM], ["/d/a.tif"], {}, undefined)).toBeNull();
    expect(shortcutsWaiting([PARAM], [], { [SHORTCUTS_2D]: true }, undefined)).toBeNull();
    expect(shortcutsWaiting([PARAM], [], {}, { [SHORTCUTS_2D]: false })).toBeNull();
    expect(shortcutsWaiting([], [], {}, undefined)).toBeNull();
  });
});
