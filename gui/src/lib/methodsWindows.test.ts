// Release regressions of Methods on a depth run's AUC windows (review round 11).
//   D7  two r11 walks (N2, H2): Methods said the AUC windows were "fitted to the shallowest stack" when
//       nothing was fitted (the default windows already lay within every stack). The recording side (an Experiment run that
//       fitted nothing sends no `windows_fitted_um`) is guarded by useDepthWindows.test.tsx; these tests guard what Methods says.

import { describe, expect, it } from "vitest";
import type { Analysis } from "@/api/types";
import { methodsParagraph } from "./analyses";

const DEFAULTS = [[0, 100], [0, 200], "full"];
const analysis = { id: "depth", input: "manifest", previewable: true, uses_blank: true, tested_metrics: [], params: [{ name: "auc_windows_um", default: DEFAULTS }] } as unknown as Analysis;
const stacks = (n: number) => Array.from({ length: n }, (_, i) => ({ label: `${i + 1}`, path: `/d/s${i}` }));

/** A depth run's record over `windows`, its stacks `depths` deep; `fitted` is the depth the record says the windows were fitted to. */
const depth = (windows: unknown[], depths: { shallowest: number; deepest: number }, fitted?: number) => ({
  tool: "depth",
  resolved: { auc_windows_um: windows, n_surface: 3, groups: [{ name: "A", stacks: stacks(2) }, { name: "B", stacks: stacks(2) }] },
  stack_depth_um: depths,
  ...(fitted === undefined ? {} : { auc_windows_fitted_to_um: fitted }),
});

describe("D7: Methods says the AUC windows were fitted only when the run's fit changed them", () => {
  it("says they were fitted, to what depth, and why, when the record holds a fit that changed the windows", () => {
    const text = methodsParagraph(depth([[0, 70], [0, 140], "full"], { shallowest: 144, deepest: 144 }, 144), [analysis]);
    expect(text).toContain("The AUC windows (0–70 and 0–140 µm) were fitted to the shallowest stack, 144 µm deep, as the default windows (0–100 and 0–200 µm) do not all lie within it.");
  });

  it("says nothing of a fit for default windows that lie within every stack, when no fit was recorded", () => {
    const text = methodsParagraph(depth(DEFAULTS, { shallowest: 475.2, deepest: 499.2 }), [analysis]);
    expect(text).not.toContain("fitted to the shallowest");
    expect(text).not.toContain("do not all lie within it");
  });
});

// A results folder written while the bug stood holds `auc_windows_fitted_to_um` beside the catalog's own default windows
// (nothing was fitted), and its Methods must not give the false reason: methodsDepth.ts writes
// the sentence only when the recorded windows differ from the analysis's default.
describe("D7 residual: records written before the fix", () => {
  it("does not give 'default windows do not all lie within it' for windows that are the default windows", () => {
    const text = methodsParagraph(depth(DEFAULTS, { shallowest: 475.2, deepest: 499.2 }, 475.2), [analysis]);
    expect(text).not.toContain("were fitted to the shallowest stack");
  });
});

// r15 depth walk G-7: on stacks that record no pixel size, the default windows (set in µm) are applied as the same
// numbers in pixels; Methods called them "0–100 and 0–200 px" as if the defaults were pixels. r38 app-real N-1: with no
// z-step too, a depth run measures along z in slices, and Methods said "in pixels here" for windows that are slices.
describe("G-7: the default windows of a run in pixels or slices", () => {
  const files = ["/d/s0", "/d/s1"];
  const run = (axes: string) => {
    const notes = files.map((f) => ({ code: "uncalibrated", text: `${f.slice(3)}.tif: no ${axes} calibration found in the file; assuming 1.0 µm per pixel on that axis.` }));
    return { ...depth([[0, 7], [0, 14], "full"], { shallowest: 19, deepest: 19 }, 19), notes, files_read: { files } };
  };
  // the catalog's depth analysis fits windows along z (`fits_windows`): its units are slices where the z-step is missing
  const depthwise = { ...analysis, fits_windows: true } as unknown as Analysis;

  it("are said as their numbers, applied in pixels here, never as pixel defaults, when only the pixel size is missing", () => {
    const text = methodsParagraph(run("y/x"), [depthwise]);
    expect(text).toContain("The AUC windows (0–7 and 0–14 px) were fitted to the shallowest stack, 19 px deep, as the default windows (0–100 and 0–200, in pixels here) do not all lie within it.");
    expect(text).not.toContain("0–200 px");
  });

  it("are said in slices here when the z-step is missing too, as depth along z is in slices", () => {
    const text = methodsParagraph(run("z/y/x"), [depthwise]);
    expect(text).toContain("The AUC windows (0–7 and 0–14 slices) were fitted to the shallowest stack, 19 slices deep, as the default windows (0–100 and 0–200, in slices here) do not all lie within it.");
    expect(text).not.toContain("in pixels here");
  });
});
