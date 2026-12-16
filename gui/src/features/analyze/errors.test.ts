import { ApiError } from "@/api/client";
import type { Param } from "@/api/types";
import { plainSettingNames, previewErrorText } from "./errors";

const param = (name: string, label: string, choice_labels: Record<string, string> | null = null) => ({ name, label, choice_labels }) as Param;
const PARAMS = [
  param("surface", "Gel surface", { detect: "Detect automatically", first_slice: "First slice" }),
  param("reducer", "Slice average"),
  param("enrich", "Brighter than surroundings by"),
  param("min_diameter_um", "Smallest structure"),
];

describe("preview errors", () => {
  it("says settings by their form labels, never their code names", () => {
    expect(plainSettingNames("surface 'detect' supports only reducer 'mean'", PARAMS)).toBe("Gel surface “Detect automatically” supports only Slice average “mean”");
    expect(plainSettingNames("params.enrich must be a positive number, got 0", PARAMS)).toBe("Brighter than surroundings by must be a positive number, got 0");
    expect(plainSettingNames("min_diameter_um is too small", PARAMS)).toBe("Smallest structure is too small");
    expect(plainSettingNames("the surface could not be found", PARAMS)).toBe("the surface could not be found");
  });

  it("turns a server error into a sentence with a fix", () => {
    const t = previewErrorText(new ApiError(422, "surface 'detect' supports only reducer 'mean'"), PARAMS);
    expect(t.message).toBe("Gel surface “Detect automatically” supports only Slice average “mean”.");
    expect(t.fix).toMatch(/Change the settings/);
  });

  it("never sends to the settings a problem no setting can fix", () => {
    const nan = previewErrorText(new ApiError(422, "volume contains NaN or inf"), PARAMS, ["/d/s1.tif"]);
    expect(nan.message).toBe("The stack holds values that are not numbers (NaN or infinite), so structures cannot be found in it.");
    expect(nan.fix).not.toMatch(/Change the settings/);
    const flat = previewErrorText(new ApiError(422, "near-surface reference is 0 (non-positive or NaN); cannot normalise (check background subtraction / surface orientation)"), PARAMS, ["/d/sample 1.tif", "/d/no fluo.tif"]);
    expect(flat.message).toBe("The first slices of sample 1.tif hold no signal after the blank is subtracted, so the profile cannot be normalised.");
    expect(flat.fix).toBe("Choose another blank, or none, or set the sample surface to be detected automatically.");
    const noBlank = previewErrorText(new ApiError(422, "near-surface reference is nan (non-positive or NaN); cannot normalise (check background subtraction / surface orientation)"), PARAMS, ["/d/sample 1.tif", ""]);
    expect(noBlank.message).toBe("The first slices of sample 1.tif hold no signal, so the profile cannot be normalised.");
    // a stack of one value: no setting gives it contrast
    const constant = previewErrorText(new ApiError(422, "s1.tif: every voxel holds 1000: there is no contrast to measure."), PARAMS, ["/d/s1.tif"]);
    expect(constant.fix).toBe("No setting changes this: the stack holds one value throughout. Open another stack.");
  });

  it("says a depth-range problem in words", () => {
    const t = previewErrorText(new ApiError(422, "AUC window [100, 50] must be [z0, z1] with 0 <= z0 < z1 (µm)"), PARAMS);
    expect(t.message).toBe("The depth range 100–50 µm must start at 0 or deeper and end deeper than it starts.");
  });

  it("says Live/Dead's channel refusals in words, naming the channels", () => {
    const same = previewErrorText(new ApiError(422, "live and dead are both channel 0 of ['Alexa Fluor 488', 'PI']; set live_channel and dead_channel explicitly"));
    expect(same.message).toBe("Live and dead are the same channel (Alexa Fluor 488): choose PI for dead.");
    const one = previewErrorText(new ApiError(422, "channel 1 requested but the file has 1 channels ['DAPI']"));
    expect(one.message).toBe("This stack has one channel (DAPI), so it has no live and dead channels to count.");
    // correctness-r9 5.4: only a nuclear stain left for a role is asked for, never counted
    const nuclear = previewErrorText(new ApiError(422, "no channel name identifies the dead channel among ['DAPI', 'Alexa Fluor 647'], and the channel left by position (DAPI) is a nuclear stain or transmitted light, not a dead dye; set dead_channel to choose it"));
    expect(nuclear.message).toBe("No channel name shows a dead dye, and the channel left, DAPI, is a nuclear stain or transmitted light, which marks every cell or none: choose the dead channel.");
    // the refusal says what to choose: no second "Change the settings" under it
    expect(nuclear.fix).toBe("");
    const listed = previewErrorText(new ApiError(422, "no channel name identifies the live channel among ['x'], and the channel left by position (DAPI, Ki-67) is a nuclear stain"));
    expect(listed.message).toContain("the channel left, “DAPI, Ki-67”, is a nuclear stain");
    // several channels left, each named as the stack names it (r14 ood L11)
    const three = previewErrorText(new ApiError(422, "no channel name identifies the live channel among ['DAPI', 'Phalloidin-488', 'Ki-67 (Cy5)'], and the channel left by position (DAPI, Phalloidin-488, Ki-67 (Cy5)) is a nuclear stain or transmitted light, not a live dye; set live_channel to choose it"));
    expect(three.message).toBe("No channel name shows a live dye, and the channels left, “DAPI”, “Phalloidin-488”, “Ki-67 (Cy5)”, are nuclear or structural stains or transmitted light, which mark every cell or none: choose the live channel.");
    // an apoptosis marker is said as one, never as a nuclear stain
    const annexin = previewErrorText(new ApiError(422, "no channel name identifies the live channel among ['Annexin V-FITC', 'PI'], and the channel left by position (Annexin V-FITC) is an apoptosis marker or a fixed-cell stain, not a live dye; set live_channel to choose it"));
    expect(annexin.message).toBe("No channel name shows a live dye, and the channel left, Annexin V-FITC, is an apoptosis marker or a fixed-cell stain, which is no live or dead dye: choose the live channel.");
    const markers = previewErrorText(new ApiError(422, "no channel name identifies the dead channel among ['Annexin V-FITC', 'Phalloidin-488'], and the channel left by position (Annexin V-FITC, Phalloidin-488) is an apoptosis marker or a fixed-cell stain, not a dead dye; set dead_channel to choose it"));
    expect(markers.message).toBe("No channel name shows a dead dye, and the channels left, “Annexin V-FITC”, “Phalloidin-488”, are apoptosis markers or fixed-cell stains, which are no live or dead dyes: choose the dead channel.");
  });

  it("gives an unreadable stack's reason once, with no setting to change (S17)", () => {
    const said = "cannot read a.oif: its data folder “a.oif.files” is missing beside it; copy the .oif file together with that folder from the microscope";
    const t = previewErrorText(new ApiError(422, said), PARAMS, ["/d/a.oif", ""]);
    expect(t.message).toBe("a.oif cannot be read: its data folder “a.oif.files” is missing beside it; copy the .oif file together with that folder from the microscope.");
    expect(t.fix).toBe("No setting changes this: open another stack.");
  });
});
