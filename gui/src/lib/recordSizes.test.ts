// A size a run took in pixels or in µm is one row in the Record, as the form shows it: the one that applied, "Off" when off (review r44 HLP-1).

import { describe, expect, it } from "vitest";
import type { Param } from "@/api/types";
import { readRecord, settingLabel } from "./record";
import { sizeReplaced } from "./recordCompute";

const quant3d = { tool: "quant3d", status: "complete", input_dir: "/d/B", output_dir: "/out", _environment: { python: "3.13.5", packages: { fluorostats: "0.11.0" } } };
const rows = (config: Record<string, unknown>) => readRecord({ ...quant3d, ...config })!.settings.filter((s) => /^(bg_radius|min_size)/.test(s.key));

describe("which unit of a size the Record lists", () => {
  it("is the radius in µm when it applied", () => {
    expect(rows({ bg_radius: 0, bg_radius_um: 3 }).map((s) => [s.key, s.value])).toEqual([["bg_radius_um", "3 µm"]]);
  });

  it("is the radius in pixels, said as the form says it, when that applied", () => {
    expect(rows({ bg_radius: 6, bg_radius_um: 0 }).map((s) => [s.key, s.value])).toEqual([["bg_radius", "6 px"]]);
    const params = new Map([
      ["bg_radius", { name: "bg_radius", label: "Uneven background correction" } as Param],
      ["bg_radius_um", { name: "bg_radius_um", label: "Background correction radius" } as Param],
    ]);
    expect(settingLabel("bg_radius", params)).toBe("Background correction radius");
    expect(settingLabel("bg_radius_um", params)).toBe("Background correction radius");
  });

  it("is one row, Off, when the correction was off", () => {
    expect(rows({ bg_radius: 0, bg_radius_um: 0 }).map((s) => [s.key, s.value])).toEqual([["bg_radius_um", "Off"]]);
  });

  it("keeps the pixel row alone for a record that has no radius in µm", () => {
    expect(rows({ bg_radius: 0 }).map((s) => [s.key, s.value])).toEqual([["bg_radius", "Off"]]);
  });

  it("says which size limit applied, as before", () => {
    expect(rows({ min_size: 64, min_size_um3: 50 }).map((s) => s.key)).toEqual(["min_size_um3"]);
    expect(rows({ min_size: 64, min_size_um3: 0 }).map((s) => s.key)).toEqual(["min_size"]);
  });

  it("is the same answer for the Repeat menu and the run plan, which list settings by it", () => {
    expect(sizeReplaced({ bg_radius: 0, bg_radius_um: 3 }, "bg_radius")).toBe(true);
    expect(sizeReplaced({ bg_radius: 0, bg_radius_um: 3 }, "bg_radius_um")).toBe(false);
    expect(sizeReplaced({ bg_radius: 6, bg_radius_um: 0 }, "bg_radius")).toBe(false);
    expect(sizeReplaced({ bg_radius: 6, bg_radius_um: 0 }, "bg_radius_um")).toBe(true);
    expect(sizeReplaced({ bg_radius: 0, bg_radius_um: 0 }, "bg_radius")).toBe(true);
    expect(sizeReplaced({ bg_radius: 0, bg_radius_um: 0 }, "bg_radius_um")).toBe(false);
    expect(sizeReplaced({ sigma: 1 }, "sigma")).toBe(false);
  });
});
