import type { Param } from "@/api/types";
import { changeSentence, changedSettings, settingText, type Snapshot } from "./changeSentence";

const param = (name: string, label: string, unit: string | null = null, extra: Partial<Param> = {}): Param =>
  ({ name, label, help: "", kind: "number", default: 0, min: null, max: null, step: null, unit, choices: null, choice_labels: null, advanced: false, invert: false, ...extra }) as Param;
const PARAMS = [param("min_diameter_um", "Smallest structure", "µm"), param("enrich", "Brighter than surroundings by", "×"), param("surface", "Gel surface", null, { kind: "choice", choice_labels: { detect: "Detect automatically", first_slice: "First slice" } })];

const snap = (body: Record<string, unknown>, found: string, share: string, path = "/d/s.oib"): Snapshot => ({
  request: { kind: "domains", body: { path, blank: "/d/control.oib", ...body } },
  rows: [
    { key: "n_domains", label: "Structures found", value: found },
    { key: "volume_fraction", label: "Share of gel volume", value: share, unit: "%" },
  ],
});

describe("changeSentence", () => {
  it("names the setting with its old and new values and how the readout moved", () => {
    const prev = snap({ params: { min_diameter_um: 10, enrich: 1.5 } }, "115", "41.2");
    const next = snap({ params: { min_diameter_um: 20, enrich: 1.5 } }, "103", "38.4");
    expect(changeSentence(prev, next, PARAMS)).toBe(
      "With smallest structure at 20\u202fµm instead of 10\u202fµm, 12 fewer structures found and share of gel volume fell from 41.2\u202f% to 38.4\u202f%.",
    );
  });

  it("says a switch as turned on or off, and counts the results it added", () => {
    const count = [...PARAMS, param("count_objects", "Count objects", null, { kind: "boolean" })];
    const prev = snap({ count_objects: false }, "7", "4.1");
    const next = { ...snap({ count_objects: true }, "7", "4.1"), rows: [...prev.rows, { key: "n_objects", label: "Objects", value: "13" }, { key: "mean_area", label: "Mean area", value: "2.5", unit: "µm²" }] };
    expect(changeSentence(prev, next, count)).toBe("Turning on “Count objects” added 2 results: objects 13 and mean area 2.5 µm².");
    expect(changeSentence(next, prev, count)).toBe("Turning off “Count objects”, the readout did not change.");
  });

  it("counts results added to the list below the readout, never saying nothing changed when they came", () => {
    const count = [...PARAMS, param("count_objects", "Count objects", null, { kind: "boolean" })];
    const prev = { ...snap({ count_objects: false }, "7", "4.1"), results: 9 };
    const next = { ...snap({ count_objects: true }, "7", "4.1"), results: 12 };
    expect(changeSentence(prev, next, count)).toBe("Turning on “Count objects” added 3 results.");
    expect(changeSentence(next, prev, count)).toBe("Turning off “Count objects” removed 3 results.");
    const moved = { ...snap({ count_objects: true }, "8", "4.1"), results: 12 };
    expect(changeSentence(prev, moved, count)).toBe("Turning on “Count objects”, structures found rose from 7 to 8, and added 3 results.");
  });

  // Regression (r31 synthetic N42): "Turning on the channel is a label image ..., 1 more separate pieces."
  it("names a switch by its label, and says a step of one from and to, never as a plural of one", () => {
    const labels = [...PARAMS, param("channel_is_labels", "The channel is a label image", null, { kind: "boolean" })];
    const prev = snap({ channel_is_labels: false }, "7", "4.1");
    const next = snap({ channel_is_labels: true }, "8", "4.1");
    expect(changeSentence(prev, next, labels)).toBe("Turning on “The channel is a label image”, structures found rose from 7 to 8.");
    expect(changeSentence(prev, snap({ channel_is_labels: true }, "9", "4.1"), labels)).toBe("Turning on “The channel is a label image”, 2 more structures found.");
  });

  it("counts several changed settings, and says when the readout held still", () => {
    const prev = snap({ params: { min_diameter_um: 10, enrich: 1.5 } }, "7", "4.1");
    const next = snap({ params: { min_diameter_um: 12, enrich: 1.6 } }, "7", "4.1");
    expect(changeSentence(prev, next, PARAMS)).toBe("After changing 2 settings, the readout did not change.");
    const enrich = snap({ params: { min_diameter_um: 12, enrich: 1.7 } }, "7", "4.1");
    expect(changeSentence(next, enrich, PARAMS)).toBe("With brighter than surroundings by 1.7 × instead of 1.6 ×, the readout did not change.");
  });

  it("says more, and rose, when numbers go up; words for choices and the blank", () => {
    const prev = snap({ surface: "detect" }, "2", "1.0");
    const next = snap({ surface: "first_slice" }, "5", "1.5");
    expect(changeSentence(prev, next, PARAMS)).toBe(
      "With gel surface set to “First slice” instead of “Detect automatically”, 3 more structures found and share of gel volume rose from 1.0\u202f% to 1.5\u202f%.",
    );
    const blank = { ...next, request: { ...next.request, body: { ...next.request.body, blank: "/d/blank 2.oib" } } };
    expect(changeSentence(next, blank, PARAMS)).toBe("With the blank at blank 2.oib instead of control.oib, the readout did not change.");
  });

  it("is silent for another stack or analysis, or when nothing changed", () => {
    const a = snap({}, "2", "1.0");
    expect(changeSentence(a, snap({}, "3", "1.0", "/d/other.oib"), PARAMS)).toBeNull();
    expect(changeSentence(a, { ...a, request: { ...a.request, kind: "quant3d" } }, PARAMS)).toBeNull();
    expect(changeSentence(a, a, PARAMS)).toBeNull();
  });

  it("reports a readout that moved on its own, and values that are not numbers", () => {
    expect(changeSentence(snap({}, "2", "1.0"), snap({}, "2", "—"), PARAMS)).toBe("Since the last preview, share of gel volume changed from 1.0\u202f% to —\u202f%.");
  });
});

describe("settingText and changedSettings", () => {
  it("writes values as rows show them", () => {
    expect(settingText(PARAMS[0], 20)).toBe("20\u202fµm");
    expect(settingText(undefined, true)).toBe("on");
    expect(settingText(undefined, false)).toBe("off");
    expect(settingText(undefined, null)).toBe("none");
    expect(settingText(undefined, [1, 2])).toBe("1, 2");
    expect(settingText(undefined, "otsu")).toBe("otsu");
    // AUC depth windows stay ranges, never a flat list of numbers
    expect(settingText(undefined, [[0, 100], [0, 200], "full"])).toBe("0–100 µm, 0–200 µm, full depth");
  });
  it("ignores the stack path", () => {
    expect(changedSettings({ kind: "domains", body: { path: "/a", channel: 0 } }, { kind: "domains", body: { path: "/b", channel: 1 } })).toEqual([
      { name: "channel", before: 0, after: 1 },
    ]);
  });
});
