// Methods sentences read from facts a run records beside its settings: single planes (`n_slices`), channels named only
// by a laser line (`channel_guesses`), the depths its stacks reach (`stack_depth_um`), and the omnibus a stats command wrote.

import { describe, expect, it } from "vitest";
import { methodsParagraph } from "./analyses";
import { readRecord } from "./record";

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
    expect(text).toContain("Each channel of the single-plane images was segmented with otsu thresholding, cleaned by morphological opening,");
    expect(text).toContain("cells were counted on the images");
    expect(text).not.toMatch(/maximum-projected|projections|\(3d|3D \(/i);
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
    expect(small).toContain("the condition-means chart draws each mean ± SD (the SEM × √n, as every condition has fewer than 10 samples), the per-measure charts every stack's value.");
    expect(methodsParagraph(viability({}, 12))).toContain("the condition-means chart draws each mean ± SEM, the per-measure charts every stack's value.");
    const drawn = methodsParagraph({ ...viability({}, 3), resolved: { ...(viability({}, 3).resolved as object), figures: true } });
    expect(drawn).toContain(", and the run's box plots each condition's median and quartiles over its stacks (for fewer than 5 stacks, the stacks and their mean).");
    expect(small).not.toContain("± SD in the condition charts");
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

  it("says the windows were set from the shallowest stack when they are the defaults fitted to it", () => {
    const analysis = { id: "depth", input: "manifest", previewable: true, uses_blank: true, tested_metrics: [], params: [{ name: "auc_windows_um", default: [[0, 100], [0, 200], "full"] }] };
    const text = methodsParagraph(depth([[0, 70], [0, 140], "full"], { shallowest: 144, deepest: 144 }), [analysis as never]);
    expect(text).toContain("The AUC windows were set from the shallowest stack, 144 µm deep (half its depth, its depth and the full profile), as the default windows (0–100 and 0–200 µm) do not all lie within it.");
    expect(text).not.toContain("reaches past");
  });

  it("says a window that reaches past the shallowest stack covers only what each stack reaches", () => {
    const text = methodsParagraph(depth([[0, 100], [0, 200]], { shallowest: 139, deepest: 475 }));
    expect(text).toContain("The 0–200 µm window reaches past the shallowest stack (139 µm deep): each stack's area covers only the depth it reaches, so those areas are over different depths.");
  });

  it("says the full-depth window spans each stack's own depth when they differ", () => {
    const text = methodsParagraph(depth([[0, 100], "full"], { shallowest: 139, deepest: 475 }));
    expect(text).toContain("The full-depth window spans each stack's own depth (139–475 µm), so its areas are over different depths.");
    expect(text).not.toContain("reaches past");
  });

  it("says nothing more when every window lies within every stack, or nothing was recorded", () => {
    for (const r of [depth([[0, 100], "full"], { shallowest: 300, deepest: 305 }), depth([[0, 100]], null)]) {
      expect(methodsParagraph(r)).not.toMatch(/shallowest stack|own depth/);
    }
  });
});

describe("the stats command's Methods name its omnibus test (W49)", () => {
  const stats = (analyses: string[], groups: string[]) => ({ tool: "stats", table: "/d/t.csv", group: "condition", groups, analyses, metrics: ["volume_fraction"] });

  it("names the Kruskal–Wallis test it ran across every group", () => {
    expect(methodsParagraph(stats(["omnibus"], ["A", "B", "C"]))).toContain("a Kruskal–Wallis test of each measure across all 3 groups at once, with Benjamini–Hochberg false-discovery-rate correction across the measures");
  });

  it("says pairs with three or more groups also tested across all groups, and two groups did not", () => {
    expect(methodsParagraph(stats(["pairs"], ["A", "B", "C"]))).toContain("and, across all 3 groups at once, a Kruskal–Wallis test of each measure");
    expect(methodsParagraph(stats(["pairs"], ["A", "B"]))).not.toContain("Kruskal");
  });
});
