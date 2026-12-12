import { describe, expect, it } from "vitest";
import type { Imaging, Param } from "@/api/types";
import { SHORTCUTS_2D, withShortcuts } from "./shortcuts2d";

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
});
