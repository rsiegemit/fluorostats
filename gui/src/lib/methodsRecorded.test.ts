// Methods sentences read from facts a run records beside its settings: single planes (`n_slices`), channels named only
// by a laser line (`channel_guesses`), the depths its stacks reach (`stack_depth_um`), and the omnibus a stats command wrote.

import { describe, expect, it } from "vitest";
import { methodsParagraph } from "./analyses";
import { readRecord } from "./record";
import { CATALOG } from "@/test/catalog";

const stacks = (n: number) => Array.from({ length: n }, (_, i) => ({ label: `s${i + 1}`, path: `/d/s${i + 1}.tif` }));

/** A Live/Dead record of one condition of `n` stacks, with `extra` beside its resolved manifest. */
function viability(extra: Record<string, unknown>, n = 2): Record<string, unknown> {
  return {
    tool: "viability",
    resolved: { count_method: "cc", seg: { method: "otsu", opening: "ball" }, groups: [{ name: "A", stacks: stacks(n) }] },
    ...extra,
  };
}

describe("Live/Dead Methods on single planes (C1/P44/S18)", () => {
  it("never says maximum-projected over depth, or a 3D opening, for single-plane images", () => {
    const text = methodsParagraph(viability({ n_slices: { min: 1, max: 1 } }));
    expect(text).toContain("Each channel of the single-plane images was segmented with otsu thresholding, cleaned by morphological opening (a disk of radius 1 pixel),");
    expect(text).toContain("cells were counted on the images");
    expect(text).not.toMatch(/maximum-projected|projections|\(3d|3D \(/i);
  });

  it("calls a sample an image, never a stack, on single-plane images (r14 hc L-q)", () => {
    const text = methodsParagraph(viability({ n_slices: { min: 1, max: 1 }, resolved: { ...viability({}).resolved as object, figures: true } }));
    expect(text).toContain("Values are reported per image, and the tables give each condition's mean with its SEM.");
    expect(text).toContain("over its images (for fewer than 5 images, the images and their mean)");
    expect(text).not.toMatch(/\bstacks?\b/i);
  });

  it("says stacks are projected and single planes used as they are, when a run has both", () => {
    const text = methodsParagraph(viability({ n_slices: { min: 1, max: 12 } }));
    expect(text).toContain("Each channel was maximum-projected over depth (single-plane images were used as they are) and segmented");
  });

  it("keeps the stack wording for stacks, and for a record that does not say", () => {
    for (const extra of [{ n_slices: { min: 8, max: 30 } }, {}]) {
      const text = methodsParagraph(viability(extra));
      expect(text).toContain("Each channel was maximum-projected over depth and segmented");
      expect(text).not.toContain("single-plane");
    }
  });

  it("records the slice count as a fact, never as a setting", () => {
    const record = readRecord(viability({ n_slices: { min: 1, max: 1 }, channel_guesses: [] }))!;
    expect(record.slices).toEqual({ min: 1, max: 1 });
    expect(record.settings.map((s) => s.key)).not.toContain("n_slices");
  });
});

describe("Methods say what each chart and figure draws (r10)", () => {
  it("says ± SD where the condition-means chart draws it, ± SEM otherwise, and the run's own figures", () => {
    const small = methodsParagraph(viability({}, 3));
    expect(small).toContain("The condition-means chart draws each mean ± SD (the SEM × √n, as every condition has fewer than 10 samples); the per-measure charts draw every stack's value.");
    expect(methodsParagraph(viability({}, 12))).toContain("The condition-means chart draws each mean ± SEM; the per-measure charts draw every stack's value.");
    // a condition with no stack does not decide it, as on the chart (r14 corr M-A)
    const empty = { ...viability({}, 3), resolved: { count_method: "cc", seg: { method: "otsu", opening: "ball" }, groups: [{ name: "A", stacks: stacks(3) }, { name: "B", stacks: [] }] } };
    expect(methodsParagraph(empty)).toContain("The condition-means chart draws each mean ± SD (the SEM × √n");
    const drawn = methodsParagraph({ ...viability({}, 3), resolved: { ...(viability({}, 3).resolved as object), figures: true } });
    expect(drawn).toContain("; the run's box plots draw each condition's median and quartiles over its stacks (for fewer than 5 stacks, the stacks and their mean).");
    expect(small).not.toContain("± SD in the condition charts");
  });

  it("names the depth-profile chart, ± SEM, for a depth run, which has no other condition-means chart (r13 walk-6 M7)", () => {
    const depth = { tool: "depth", resolved: { auc_windows_um: [[0, 100]], groups: [{ name: "A", stacks: stacks(3) }, { name: "B", stacks: stacks(3) }] } };
    const text = methodsParagraph(depth);
    expect(text).toContain("and the tables give each condition's mean with its SEM. The depth-profile chart shades each condition's mean ± SEM; the per-measure charts draw every stack's value");
    expect(text).not.toContain("condition-means chart");
    // the run's window figures follow the board's rule: three stacks a condition draw the SD (`stats.spread_is_sd`)
    expect(text).toContain("the run's figures draw each condition's mean ± SD (no whisker for fewer than 3 stacks)");
    const many = { ...depth, resolved: { ...depth.resolved, groups: depth.resolved.groups.map((g) => ({ ...g, stacks: stacks(10) })) } };
    expect(methodsParagraph(many)).toContain("the run's figures draw each condition's mean ± SEM (no whisker");
  });

  it("names the control the user chose, by its flag or the manifest's control, and only then (r13 walk-6 M8)", () => {
    const groups = [{ name: "B", stacks: stacks(3) }, { name: "A", control: true, stacks: stacks(3) }];
    const said = "A was taken as the control (for display only; it does not change the tests).";
    expect(methodsParagraph({ ...viability({}), resolved: { ...(viability({}).resolved as object), groups } })).toContain(said);
    const named = { ...(viability({}).resolved as object), control: "A", groups: groups.map(({ name, stacks: s }) => ({ name, stacks: s })) };
    expect(methodsParagraph({ ...viability({}), resolved: named })).toContain(said);
    expect(methodsParagraph(viability({}, 3))).not.toContain("control (for display");
  });
});

describe("Live/Dead channels named only by a laser line or colour (P9)", () => {
  const guess = (stack: string, roles: Record<string, string>) => ({ group: "A", stack, role: "primary", guessed: roles });

  it("says a channel every stack names only by its laser line is a guess, never identified by its name", () => {
    const text = methodsParagraph(viability({ channel_guesses: [guess("s1", { live: "488 nm", dead: "561 nm" }), guess("s2", { live: "488 nm", dead: "561 nm" })] }));
    expect(text).toContain("live and dead channels taken by their laser line or colour (live: “488 nm”; dead: “561 nm”), as no channel name showed a live or dead dye's own name: a guess");
    expect(text).not.toContain("identified by");
  });

  it("says in how many stacks a role was only guessed, beside one identified by name", () => {
    const text = methodsParagraph(viability({ channel_guesses: [guess("s1", { dead: "Red" })] }));
    expect(text).toContain("live channel identified by its channel name, dead channel identified by its channel name, in one of 2 stacks only by a laser line or colour (a guess)");
  });
});

describe("depth Methods on the windows' reach (FC4)", () => {
  const depth = (windows: unknown[], depths: { shallowest: number; deepest: number } | null) => ({
    tool: "depth",
    resolved: { auc_windows_um: windows, n_surface: 3, groups: [{ name: "A", stacks: stacks(2) }] },
    ...(depths ? { stack_depth_um: depths } : {}),
  });

  it("says the windows were fitted to the shallowest stack, from the depth the run recorded (FC4)", () => {
    const analysis = { id: "depth", input: "manifest", previewable: true, uses_blank: true, tested_metrics: [], params: [{ name: "auc_windows_um", default: [[0, 100], [0, 200], "full"] }] };
    const fitted = { ...depth([[0, 70], [0, 140], "full"], { shallowest: 144, deepest: 144 }), auc_windows_fitted_to_um: 144 };
    const text = methodsParagraph(fitted, [analysis as never]);
    expect(text).toContain("The AUC windows (0–70 and 0–140 µm) were fitted to the shallowest stack, 144 µm deep, as the default windows (0–100 and 0–200 µm) do not all lie within it.");
    expect(text).not.toContain("reaches past");
    // an older run that records no fit says nothing of one, even with the same windows
    expect(methodsParagraph(depth([[0, 70], [0, 140], "full"], null), [analysis as never])).not.toContain("fitted to the shallowest");
    expect(readRecord(fitted)!.settings.map((s) => s.key)).not.toContain("auc_windows_fitted_to_um");
  });

  it("lists how a time-lapse was read once, as its form names it, kept in the manifest and beside it (r14 ood N2)", () => {
    const analysis = { id: "depth", title: "Depth", params: [{ name: "time_points", label: "Time-lapse files", kind: "choice", choice_labels: { first: "First time point", max: "Maximum over time" } }] };
    const kept = { ...depth([[0, 100]], null), time_points: "max", resolved: { auc_windows_um: [[0, 100]], time_points: "max", groups: [{ name: "A", stacks: stacks(2) }] } };
    const said = readRecord(kept, [analysis as never])!.settings.filter((s) => s.key === "time_points");
    expect(said).toEqual([{ key: "time_points", label: "Time-lapse files", value: "Maximum over time" }]);
  });

  it("says a window that reaches past the shallowest stack covers only what each stack reaches", () => {
    const text = methodsParagraph(depth([[0, 100], [0, 200]], { shallowest: 139, deepest: 475 }));
    expect(text).toContain("The 0–200 µm window reaches past the shallowest stack (139 µm deep): each stack's area covers only the depth it reaches, so the areas span different depths.");
  });

  it("says the full-depth window spans each stack's own depth when they differ", () => {
    const text = methodsParagraph(depth([[0, 100], "full"], { shallowest: 139, deepest: 475 }));
    expect(text).toContain("The full-depth window spans each stack's own depth (139–475 µm); full-depth areas were compared only between conditions whose stacks reach one depth (within one z-step or 1 % of the deeper).");
    expect(text).not.toContain("reaches past");
  });

  it("says nothing more when every window lies within every stack, or nothing was recorded", () => {
    for (const r of [depth([[0, 100], "full"], { shallowest: 300, deepest: 302 }), depth([[0, 100]], null)]) {
      expect(methodsParagraph(r)).not.toMatch(/shallowest stack|own depth/);
    }
  });
});

describe("the correction after the measures (r14 corr L-b)", () => {
  it("follows a semicolon, never a second parenthesis, when the last measure ends in one", () => {
    const groups = [{ name: "A", stacks: stacks(3) }, { name: "B", stacks: stacks(3) }];
    const analysis = { ...CATALOG.find((a) => a.id === "viability")!, tested_metrics: ["live_cov_frac", "viability_area"] };
    const text = methodsParagraph({ tool: "viability", resolved: { count_method: "cc", seg: { method: "otsu", opening: "ball" }, groups } }, [analysis]);
    expect(text).not.toMatch(/\) \(Benjamini/);
    expect(text).toMatch(/viability \(by area\); Benjamini–Hochberg false-discovery-rate correction across [^;]+; effect sizes/);
  });
});
