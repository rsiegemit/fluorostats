// r15 desktop L13: on the same stack, Explore and Experiment describe the settings alike: one count of further settings,
// the dye's name set from the channel's name and the 2D shortcuts compared on z-stacks in both.
import { describe, expect, it } from "vitest";
import type { Analysis, Imaging, Param, StackMeta } from "@/api/types";
import { defaultValues, moreText } from "@/components";
import { shownParams } from "@/components/settingsModel";
import { offeredSettings } from "@/features/experiment/offeredSettings";
import { SHORTCUTS_2D, withShortcuts } from "@/features/experiment/shortcuts2d";
import { withSignalLabel } from "@/features/experiment/useDepthWindows";
import { givenValues } from "@/features/experiment/useExperimentSetup";
import { render, screen } from "@testing-library/react";
import { carriedSettings, exploreGiven, exploreParams, stackDefaults } from "./exploreDefaults";
import { RunOnlyNote } from "./SettingsSection";

const param = (name: string, value: unknown, advanced = false, kind = "text"): Param => ({ name, label: name, help: "", kind, default: value, advanced }) as Param;
const DEPTH = { id: "depth", fits_windows: true, params: [param("channel", 0, false, "channel"), param("signal_label", "FITC-dextran", true), param("parametric", false, true, "boolean"), param("time_points", "first", true, "choice"), param("workers", 1, true, "int")] } as unknown as Analysis;
const VIABILITY = { id: "viability", params: [param("live_channel", 0, false, "channel"), param(SHORTCUTS_2D, false, false, "boolean"), param("time_points", "first", true, "choice"), param("workers", 1, true, "int")] } as unknown as Analysis;
const PATH = "/d/A/s1.tif";
const meta = (slices: number): StackMeta =>
  ({ path: PATH, name: "s1.tif", shape: [1, slices, 64, 64], dtype: "uint16", voxel_size_um: [2, 1, 1], voxel_size_source: "file", channels: [{ index: 0, name: "Alexa Fluor 488", display_min: 0, display_max: 1 }], warnings: [] }) as StackMeta;
const imaging = (slices: number) => new Map<string, Imaging>([[PATH, { shape: [1, slices, 64, 64], voxel_um: [2, 1, 1], calibrated: true, channels: ["Alexa Fluor 488"], constant: null }]]);

/** The "N more settings" line each tab shows, and its 2D-shortcuts value. */
function explore(analysis: Analysis, slices: number) {
  const values = stackDefaults(analysis, meta(slices), null);
  const advanced = shownParams(exploreParams(analysis, meta(slices)), values).filter((p) => p.advanced);
  return { line: moreText(advanced, values, exploreGiven(analysis, meta(slices), null)), values };
}
function experiment(analysis: Analysis, slices: number) {
  const chosen = defaultValues(analysis.params);
  const labelled = analysis.fits_windows ? withSignalLabel(chosen, meta(slices).channels, undefined, "FITC-dextran") : chosen;
  const values = withShortcuts(labelled, analysis.params, undefined, [PATH], imaging(slices));
  const given = givenValues(chosen, [[labelled, "the channel's name"], [values, "the stacks' slices"]], null, undefined);
  const advanced = shownParams(offeredSettings(analysis.params, { conditions: false, timeLapse: false }), values).filter((p) => p.advanced);
  return { line: moreText(advanced, values, given), values };
}

describe("the settings of one stack in Explore and in Experiment", () => {
  it("count the same further settings and say the dye's name came from the channel's name", () => {
    expect(explore(DEPTH, 10).line).toBe("3 more settings, 1 set from the channel's name");
    expect(explore(DEPTH, 10).line).toBe(experiment(DEPTH, 10).line);
    expect(explore(VIABILITY, 10).line).toBe(experiment(VIABILITY, 10).line);
  });

  it("offer the time-lapse setting only for a time-lapse", () => {
    expect(exploreParams(DEPTH, { ...meta(10), time_points: 5 }).map((p) => p.name)).toContain("time_points");
    expect(exploreParams(DEPTH, meta(10)).map((p) => p.name)).not.toContain("time_points");
  });

  it("compare the 2D shortcuts with 3D on a z-stack in both, never on a single plane", () => {
    expect(explore(VIABILITY, 10).values[SHORTCUTS_2D]).toBe(true);
    expect(experiment(VIABILITY, 10).values[SHORTCUTS_2D]).toBe(true);
    expect(exploreGiven(VIABILITY, meta(10), null).fromEach?.[SHORTCUTS_2D]).toBe("the stack's slices");
    expect(explore(VIABILITY, 1).values[SHORTCUTS_2D]).toBe(false);
  });

  it("carry to Experiment none of what the experiment's stacks decide, unless the person set it", () => {
    const own = stackDefaults(DEPTH, meta(10), null);
    expect(carriedSettings(own, own)).not.toHaveProperty("signal_label");
    expect(carriedSettings({ ...own, signal_label: "Dextran 2000" }, own)).toHaveProperty("signal_label", "Dextran 2000");
    const viability = stackDefaults(VIABILITY, meta(10), null);
    expect(carriedSettings(viability, viability)).not.toHaveProperty(SHORTCUTS_2D);
    expect(carriedSettings({ ...viability, [SHORTCUTS_2D]: false }, viability)).not.toHaveProperty(SHORTCUTS_2D);
  });

  it("never call the stack's own 2D shortcuts a run-only change of the preview", () => {
    const previewed = { ...VIABILITY, previewable: true, preview_fields: ["live_channel"] } as Analysis;
    const own = stackDefaults(previewed, meta(10), null);
    const { container } = render(<RunOnlyNote analysis={previewed} values={own} own={own} />);
    expect(container).toBeEmptyDOMElement();
    render(<RunOnlyNote analysis={previewed} values={{ ...own, [SHORTCUTS_2D]: false }} own={own} />);
    expect(screen.getByText(/applies to the run only/)).toBeInTheDocument();
  });
});
