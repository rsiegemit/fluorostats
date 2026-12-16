import { describe, expect, it } from "vitest";
import { imagingNotes, isPlanesReason, isZStackFor2d, otherPlanesAnalysis, unmeasurable, zStackFor2d } from "./imagingChecks";
import type { Imaging } from "./thumbs";
import { unreadableProblems } from "./unreadable";

const DEPTH = { id: "depth", planes: "3d", fits_windows: true, surface_check: true } as const;
const im = (over: Partial<Imaging> = {}): Imaging => ({ shape: [2, 20, 320, 320], voxel_um: [4.8, 0.828, 0.828], calibrated: true, channels: ["Alexa Fluor 488", "PI"], constant: null, ...over });

describe("checks across an experiment's stacks", () => {
  it("says which channel stands near the noise in which stacks, and nothing of one with clear signal", () => {
    const imaging = new Map([
      ["/d/A/a.oib", im({ snr: [40, 3.2] })],
      ["/d/B/b.oib", im({ snr: [35, 2.9] })],
      ["/d/B/c.oib", im({ snr: [52, 18] })],
    ]);
    expect(imagingNotes(imaging)).toEqual([
      "PI stands near the noise in 2 stacks (a.oib and b.oib: signal-to-noise 2.9 to 3.2, where noise alone reads about 3). A measure that outlines structures in that channel there may count noise; check those stacks in Explore.",
    ]);
    expect(imagingNotes(new Map([["/d/A/a.oib", im({ snr: [40, 30] })]]))).toEqual([]);
  });

  it("names two folders' stacks of one file name apart (r29 real-data noticed)", () => {
    const imaging = new Map([
      ["/d/A/p.bmp", im({ snr: [40, 3.2] })],
      ["/d/B/p.bmp", im({ snr: [35, 2.9] })],
    ]);
    expect(imagingNotes(imaging)[0]).toMatch(/in 2 stacks \(A\/p\.bmp and B\/p\.bmp:/);
  });

  it("names an unnamed channel by its position, one stack by its name, and passes over channels it could not measure", () => {
    const imaging = new Map([["/d/A/x.tif", im({ channels: ["", ""], snr: [null, 3.4] })]]);
    expect(imagingNotes(imaging)).toEqual([
      "Channel 2 stands near the noise in x.tif (signal-to-noise 3.4, where noise alone reads about 3). A measure that outlines structures in that channel there may count noise; check that stack in Explore.",
    ]);
    expect(imagingNotes(new Map([["/d/A/x.tif", im({ snr: null })]]))).toEqual([]);
  });

  it("never warns of noise for a profile over depth, and says what a reading of 0.0 means", () => {
    // a dye spread evenly through the gel: its brightest voxels are its median, signal-to-noise 0
    const even = new Map([["/d/A/even.tif", im({ channels: ["Dye"], shape: [1, 20, 64, 64], snr: [0] })]]);
    expect(imagingNotes(even, 1, DEPTH)).toEqual([]);
    // a blank holds no stain: its channels stand at the noise by design, never said
    expect(imagingNotes(new Map([["/d/A/blank.tif", im({ channels: ["Dye"], shape: [1, 20, 64, 64], snr: [1.2] })]]))).toEqual([]);
    expect(imagingNotes(even)).toEqual([
      "Dye stands near the noise in even.tif (signal-to-noise 0.0, where noise alone reads about 3, 0.0 meaning its brightest voxels are no brighter than its typical one). A measure that outlines structures in that channel there may count noise; check that stack in Explore.",
    ]);
  });

  it("never measures a single 2D image with an analysis of depth, nor an all-zero stack with any", () => {
    const imaging = new Map([
      ["/d/A/flat.png", im({ shape: [1, 1, 64, 64] })],
      ["/d/A/zeros.tif", im({ constant: 0 })],
      ["/d/A/good.oib", im()],
    ]);
    const q3 = unmeasurable(imaging, { id: "quant3d", planes: "3d" });
    expect([...q3.keys()]).toEqual(["/d/A/flat.png", "/d/A/zeros.tif"]);
    expect(q3.get("/d/A/flat.png")).toBe("it is a single 2D image, and this analysis measures z-stacks");
    expect(q3.get("/d/A/zeros.tif")).toBe("every voxel holds 0, so there is no signal to measure");
    // an analysis of single 2D images measures the plane and refuses every z-stack, saying both ways on
    const q2 = unmeasurable(imaging, { id: "quant2d", planes: "2d" });
    expect([...q2.values()].map(isZStackFor2d)).toEqual([true, true]);
    expect([...q2.keys()]).toEqual(["/d/A/zeros.tif", "/d/A/good.oib"]);
    expect(q2.get("/d/A/good.oib")).toBe(
      "it is a z-stack of 20 planes, and this analysis measures single 2D images: choose an analysis of z-stacks, or save one plane or a projection of it first",
    );
    // planes still asked about are no z-stack yet: the answer decides, never a note beside the question (r15 walk N15)
    const unnamed = new Map([["/d/A/q.tif", im({ shape: [1, 7, 64, 64], unlabelled_planes: 7 })]]);
    expect(unmeasurable(unnamed, { id: "quant2d", planes: "2d" }, false).size).toBe(0);
    expect(isZStackFor2d(unmeasurable(unnamed, { id: "quant2d", planes: "2d" }, true).get("/d/A/q.tif")!)).toBe(true);
    // a time-lapse of single planes (T on the channel-free axis) is still one plane deep
    expect(unmeasurable(new Map([["/t.tif", im({ shape: [1, 1, 64, 64] })]]), { id: "quant2d", planes: "2d" }).size).toBe(0);
    const stack = (id: string, path: string) => ({ id, path, label: null, role: "primary" as const, suggestion: null });
    const both = { folder: "/d", control: null, conditions: [{ id: "c", name: "A", color: 0, blanks: [], stacks: [stack("f", "/d/A/flat.png"), stack("z", "/d/A/zeros.tif"), stack("g", "/d/A/good.oib")] }] };
    expect(unreadableProblems(both, q3, new Set(q3.keys()))[0]!.text).toBe(
      "2 files cannot be measured: flat.png (it is a single 2D image, and this analysis measures z-stacks) and zeros.tif (every voxel holds 0, so there is no signal to measure). Leave them out to run the rest.",
    );
    const draft = { folder: "/d", control: null, conditions: [{ id: "c", name: "A", color: 0, blanks: [], stacks: [stack("s", "/d/A/zeros.tif"), stack("g", "/d/A/good.oib")] }] };
    expect(unreadableProblems(draft, q3, new Set(q3.keys()))[0]!.text).toBe("zeros.tif cannot be measured: every voxel holds 0, so there is no signal to measure. Leave it out to run the rest.");
  });

  it("offers to remove a condition nothing in which can be measured, never to leave its every file out", () => {
    const stack = (id: string, path: string) => ({ id, path, label: null, role: "primary" as const, suggestion: null });
    const reasons = new Map([
      ["/d/Flat/a.png", "it is a single 2D image, and this analysis measures z-stacks"],
      ["/d/Flat/b.png", "it is a single 2D image, and this analysis measures z-stacks"],
    ]);
    const draft = { folder: "/d", control: null, conditions: [{ id: "c", name: "Flat", color: 0, blanks: [], stacks: [stack("a", "/d/Flat/a.png"), stack("b", "/d/Flat/b.png")] }] };
    const [p] = unreadableProblems(draft, reasons, new Set(reasons.keys()), "Dye penetration with depth");
    expect(p!.text).toBe(
      "Nothing in Flat can be measured by Dye penetration with depth: a.png and b.png are single 2D images, and this analysis measures z-stacks. Remove the condition.",
    );
    // z-stacks under an analysis of single images: the reason said once, with each one's planes (r13 walk-4 N6)
    const deep = new Map(["/d/Flat/a.oib", "/d/Flat/b.oib", "/d/Flat/c.oib"].map((p, i) => [p, zStackFor2d([10, 11, 28][i]!)]));
    const stacks = { ...draft, conditions: [{ ...draft.conditions[0]!, stacks: [...deep.keys()].map((p, i) => stack(`z${i}`, p)) }] };
    expect(unreadableProblems(stacks, deep, new Set(deep.keys()), "2D coverage")[0]!.text).toBe(
      "Nothing in Flat can be measured by 2D coverage: a.oib, b.oib and c.oib are z-stacks (10, 11 and 28 planes), and this analysis measures single 2D images: choose an analysis of z-stacks, or save one plane or a projection of each first. Remove the condition.",
    );
    // with a file of another reason, each group once, in turn
    const mixed = new Map([...reasons, ["/d/Flat/z.tif", "every voxel holds 0, so there is no signal to measure"]]);
    const some = { ...draft, conditions: [{ ...draft.conditions[0]!, stacks: [...draft.conditions[0]!.stacks, stack("z", "/d/Flat/z.tif"), stack("g", "/d/Flat/good.tif")] }] };
    expect(unreadableProblems(some, mixed, new Set(mixed.keys()))[0]!.text).toBe(
      "3 files cannot be measured: a.png and b.png are single 2D images, and this analysis measures z-stacks; z.tif (every voxel holds 0, so there is no signal to measure). Leave them out to run the rest.",
    );
    expect(p).toMatchObject({ whole: true, unreadable: true });
    expect(p!.blankless).toBeUndefined();
  });

  it("offers the analysis of single 2D images first when only the files' shape stands in the way (r13 hc N3)", () => {
    const stack = (id: string, path: string) => ({ id, path, label: null, role: "primary" as const, suggestion: null });
    const flat = unmeasurable(new Map([["/d/Dose 0/img_1.tif", im({ shape: [1, 1, 64, 64] })]]), { id: "quant3d", planes: "3d" });
    const draft = { folder: "/d", control: null, conditions: [{ id: "c", name: "Dose 0", color: 0, blanks: [], stacks: [stack("a", "/d/Dose 0/img_1.tif")] }] };
    const [p] = unreadableProblems(draft, flat, new Set(flat.keys()), "3D network and coverage", "2D coverage");
    expect(p!.text).toBe("Nothing in Dose 0 can be measured by 3D network and coverage: img_1.tif: it is a single 2D image, and this analysis measures z-stacks. Measure it with 2D coverage, or remove the condition.");
    // another reason beside the shape: the other analysis would not measure every file, so removing the condition is the way on
    const zeros = new Map([...flat, ["/d/Dose 0/img_2.tif", "every voxel holds 0, so there is no signal to measure"]]);
    const two = { ...draft, conditions: [{ ...draft.conditions[0]!, stacks: [...draft.conditions[0]!.stacks, stack("b", "/d/Dose 0/img_2.tif")] }] };
    const [q] = unreadableProblems(two, zeros, new Set(zeros.keys()), "3D network and coverage", "2D coverage");
    expect(q!.text).toMatch(/\. Remove the condition\.$/);
  });

  it("finds the analysis of the other shape from the same input, the general one first", () => {
    const a = (id: string, planes: "2d" | "3d" | null, input: "folder" | "manifest", general = false) => ({ id, planes, input, general });
    const catalog = [a("depth", "3d", "manifest"), a("objects2d", "2d", "folder"), a("q3", "3d", "folder", true), a("q2", "2d", "folder", true), a("any", null, "folder")];
    expect(otherPlanesAnalysis(catalog, catalog[2])?.id).toBe("q2");
    expect(otherPlanesAnalysis(catalog, catalog[3])?.id).toBe("q3");
    expect(otherPlanesAnalysis(catalog, catalog[0])).toBeUndefined();
    expect(otherPlanesAnalysis(catalog, catalog[4])).toBeUndefined();
    expect(isPlanesReason(zStackFor2d(12))).toBe(true);
    expect(isPlanesReason("every voxel holds 0, so there is no signal to measure")).toBe(false);
  });

  it("blames the blank, not the samples, when the blank alone leaves their first slices without signal", () => {
    const stack = (id: string, path: string) => ({ id, path, label: null, role: "primary" as const, suggestion: null });
    const raw = "near-surface reference is 0 (non-positive or NaN); cannot normalise (check background subtraction / surface orientation)";
    const reasons = new Map([["/d/Z/sample 1.tif", raw], ["/d/Z/sample 2.tif", raw]]);
    const withBlank = { folder: "/d", control: null, conditions: [{ id: "c", name: "All zero", color: 0, blanks: ["/d/Z/blank.tif"], stacks: [stack("1", "/d/Z/sample 1.tif"), stack("2", "/d/Z/sample 2.tif")] }] };
    const [p] = unreadableProblems(withBlank, reasons, new Set(reasons.keys()));
    expect(p!.text).toBe("The first slices of 2 files (sample 1.tif and sample 2.tif) hold no signal after the blank is subtracted, so their profiles cannot be normalised. Remove the blank to measure them without it.");
    expect(p).toMatchObject({ blankless: true });
    expect(p!.whole).toBeUndefined();
    // without a blank the engine's words are still translated, and nothing is left: remove the condition
    const noBlank = { ...withBlank, conditions: [{ ...withBlank.conditions[0]!, blanks: [] }] };
    const [q] = unreadableProblems(noBlank, reasons, new Set(reasons.keys()));
    expect(q!.text).toBe(
      "Nothing in All zero can be measured: sample 1.tif (its first slices hold no signal, so its profile cannot be normalised) and sample 2.tif (its first slices hold no signal, so its profile cannot be normalised). Remove the condition.",
    );
    expect(q!.text).not.toMatch(/near-surface/);
  });

  it("blames an unusable blank, not its stacks, and names it", () => {
    const stack = (id: string, path: string) => ({ id, path, label: null, role: "primary" as const, suggestion: null });
    const why = "blank blank.tif: no slice has a mean > 0 (it is empty or all zero), so there is no background to subtract";
    const reasons = new Map([["/d/Z/s1.tif", why], ["/d/Z/s2.tif", why]]);
    const draft = { folder: "/d", control: null, conditions: [{ id: "c", name: "Z", color: 0, blanks: ["/d/Z/blank.tif"], stacks: [stack("1", "/d/Z/s1.tif"), stack("2", "/d/Z/s2.tif")] }] };
    const [p] = unreadableProblems(draft, reasons, new Set(reasons.keys()));
    expect(p!.text).toBe("2 files (s1.tif and s2.tif) cannot be measured with the blank blank.tif: no slice has a mean > 0 (it is empty or all zero), so there is no background to subtract. Remove the blank to measure them without it.");
    expect(p).toMatchObject({ blankless: true });
  });

  it("says when stacks were imaged at several pixel sizes or with other channels, and nothing when they agree", () => {
    const mixed = new Map([
      ["/d/A/Bottom1.oib", im({ voxel_um: [4.8, 3.977, 3.977] })],
      ["/d/A/Top3.oib", im()],
      ["/d/A/Top4.oib", im()],
      ["/d/B/x.oib", im({ voxel_um: [5, 0.935, 0.935], channels: ["FITC", "PI"] })],
      ["/d/B/uncal.png", im({ voxel_um: [1, 1, 1], calibrated: false })],
    ]);
    expect(imagingNotes(mixed)).toEqual([
      "The stacks were imaged at 3 pixel sizes: 0.828 µm (2 stacks), 0.935 µm (1 stack: x.oib) and 3.98 µm (1 stack: Bottom1.oib). Fractions compare across them; lengths, counts and areas per field depend on the field imaged.",
      "The stacks were imaged at 2 z-steps: 4.8 µm (3 stacks) and 5 µm (1 stack: x.oib). Fractions compare across them; structures along z are resolved more coarsely at the larger steps.",
      "The stacks carry different channels: Alexa Fluor 488 / PI in 4 stacks and FITC / PI in x.oib. Check that the measured channel is the same dye in every one.",
    ]);
    // an analysis of depth reads along z only; each channel set names the conditions holding it
    const conditions = new Map([...mixed.keys()].map((p) => [p, p.split("/")[2]!] as const));
    expect(imagingNotes(mixed, mixed.size, DEPTH, conditions)).toEqual([
      "The stacks were imaged at 3 pixel sizes: 0.828 µm (2 stacks), 0.935 µm (1 stack: x.oib) and 3.98 µm (1 stack: Bottom1.oib). The AUC and λ are measured along z and do not depend on it.",
      "The stacks were imaged at 2 z-steps: 4.8 µm (3 stacks) and 5 µm (1 stack: x.oib). Depth is read in µm, so the profiles compare; the larger steps resolve depth more coarsely.",
      "The stacks carry different channels: Alexa Fluor 488 / PI in 4 stacks (A and B) and FITC / PI in x.oib (B). Check that the measured channel is the same dye in every one.",
    ]);
    // a single plane has no z-step to differ by
    expect(imagingNotes(new Map([["/p", im({ shape: [2, 1, 8, 8], voxel_um: [1, 0.828, 0.828] })], ["/q", im()]]))).toEqual([]);
    expect(imagingNotes(new Map([["/a", im()], ["/b", im()]]))).toEqual([]);
    // no channel names: told apart by their count, never matched by a missing name; uncalibrated sizes are not compared
    const unnamed = new Map([
      ["/d/一/a.tif", im({ shape: [1, 5, 8, 8], channels: [], calibrated: false })],
      ["/d/二/b.tif", im({ shape: [3, 5, 8, 8], channels: ["", "", ""], calibrated: false })],
      ["/d/二/c.tif", im({ shape: [3, 5, 8, 8], channels: [], calibrated: false })],
    ]);
    expect(imagingNotes(unnamed)).toEqual(["The stacks carry different channels: 3 unnamed channels in 2 stacks and 1 unnamed channel in a.tif. Check that the measured channel is the same dye in every one."]);
  });

  it("says how many stacks a note is of while the others are still being read", () => {
    const two = new Map([["/a", im()], ["/b", im({ voxel_um: [4.8, 0.621, 0.621] })]]);
    expect(imagingNotes(two, 5)).toEqual([
      "The stacks were imaged at 2 pixel sizes: 0.621 µm (1 stack: b) and 0.828 µm (1 stack: a). Fractions compare across them; lengths, counts and areas per field depend on the field imaged (2 of 5 stacks checked so far).",
    ]);
    expect(imagingNotes(two, 2)[0]).not.toContain("checked so far");
  });
});
