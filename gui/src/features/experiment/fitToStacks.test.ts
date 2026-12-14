// Experiment settings and offers fitted to the stacks at hand rather than to one dataset.
import type { Entry, Listing } from "@/api/types";
import { aboveToRead, conditionsAbove } from "./useConditionsAbove";
import { positionNote } from "./useChannelCheck";
import { withSignalLabel } from "./useDepthWindows";

const e = (dir: string, name: string, kind: Entry["kind"] = "volume"): Entry => ({ name, path: `${dir}/${name}`, kind, size: null, modified: 0, format: null, reader_missing: null });
const listing = (path: string, names: string[], kind: Entry["kind"] = "volume"): Listing => ({ path, parent: null, entries: names.map((n) => e(path, n, kind)) });

describe("a depth run's dye name on its figures", () => {
  const settings = { channel: 1, signal_label: "Signal" };
  const channels = [
    { index: 0, name: "DAPI" },
    { index: 1, name: "Alexa Fluor 488" },
  ];

  it("is the measured channel's name, unless the user named the dye or the name says nothing", () => {
    expect(withSignalLabel(settings, channels, undefined, "Signal")).toEqual({ channel: 1, signal_label: "Alexa Fluor 488" });
    // Analyze hands over every value, the default label among them: still not the user's word
    expect(withSignalLabel(settings, channels, { signal_label: "Signal" }, "Signal").signal_label).toBe("Alexa Fluor 488");
    expect(withSignalLabel({ ...settings, signal_label: "FITC-dextran" }, channels, { signal_label: "FITC-dextran" }, "Signal").signal_label).toBe("FITC-dextran");
    expect(withSignalLabel(settings, [{ index: 1, name: "Channel 1" }], undefined, "Signal")).toBe(settings);
    expect(withSignalLabel(settings, undefined, undefined, "Signal")).toBe(settings);
    expect(withSignalLabel({ channel: 0 }, channels, undefined, "Signal")).toEqual({ channel: 0 });
  });

  // r16 depth D-1: the manifest leaves `channel` to the run's names, so the label follows the channel the run resolves
  it("is the dye channel the run resolves by name when no channel is set, wherever it sits among the channels", () => {
    const unset = { signal_label: "Signal" };
    const stainFirst = [
      { index: 0, name: "DAPI" },
      { index: 1, name: "TRITC-dextran 70 kDa" },
    ];
    expect(withSignalLabel(unset, stainFirst, undefined, "Signal").signal_label).toBe("TRITC-dextran 70 kDa");
    expect(withSignalLabel(unset, [...stainFirst].reverse().map((c, index) => ({ ...c, index })), undefined, "Signal").signal_label).toBe("TRITC-dextran 70 kDa");
    // no signal dye named: the one channel that is no nuclear stain
    expect(withSignalLabel(unset, [{ index: 0, name: "Hoechst" }, { index: 1, name: "Cy5 tracer" }], undefined, "Signal").signal_label).toBe("Cy5 tracer");
  });
});

describe("Live/Dead on stacks of one channel", () => {
  it("is said once, with the analysis that fits a single stain", () => {
    const stack = (id: string) => ({ id, path: `/d/${id}.tif`, label: null, role: "primary" as const, suggestion: null });
    const draft = { conditions: [{ id: "c", name: "A", color: 0, blanks: [], stacks: [stack("a"), stack("b")] }], folder: null, control: null };
    const meta = new Map(["a", "b"].map((id) => [`/d/${id}.tif`, { live_dead_note: "no channel name shows a dead dye", channels: [{ name: "Alexa Fluor 488" }] }]));
    expect(positionNote(draft, meta, [], false, "3D network and coverage")).toBe(
      "Every stack has one channel, so there are no live and dead channels to count: 3D network and coverage measures a single stain.",
    );
    expect(positionNote(draft, meta, [])).toBe("Every stack has one channel, so there are no live and dead channels to count.");
  });
});

describe("the folder above a condition folder", () => {
  const root: Listing = { path: "/d/Study", parent: "/d", entries: ["Gel A", "Gel B", "Gel C"].map((f) => e("/d/Study", f, "folder")) };
  const subs = ["Gel A", "Gel B", "Gel C"].map((f) => listing(`/d/Study/${f}`, ["s1.tif", "s2.tif"]));

  it("is offered when its folders look like the experiment's conditions, the open one among them", () => {
    expect(conditionsAbove("/d/Study/Gel B", { root, subs, truncated: false }, true)).toBe(true);
    expect(conditionsAbove("/d/Study/Other", { root, subs, truncated: false }, true)).toBe(false);
  });

  it("is not offered with stacks of its own, or with one condition", () => {
    expect(conditionsAbove("/d/Study/Gel B", { root: { ...root, entries: [...root.entries, e("/d/Study", "loose.tif")] }, subs, truncated: false }, true)).toBe(false);
    const one: Listing = { ...root, entries: [e("/d/Study", "Gel B", "folder")] };
    expect(conditionsAbove("/d/Study/Gel B", { root: one, subs: [subs[1]!], truncated: false }, true)).toBe(false);
  });

  it("is not offered for a folder of other things: most of its folders hold no stacks (a library of datasets)", () => {
    const names = ["Gel A", "Gel B", "Papers", "Photos", "Code"];
    const library: Listing = { ...root, entries: names.map((n) => e("/d/Study", n, "folder")) };
    const listed = [...subs.slice(0, 2), ...["Papers", "Photos", "Code"].map((f) => listing(`/d/Study/${f}`, ["notes.txt"], "other"))];
    expect(conditionsAbove("/d/Study/Gel B", { root: library, subs: listed, truncated: false }, true)).toBe(false);
  });

  it("is read even when it is a root (a browser's root that is the dataset), never a home folder or above every root", () => {
    // the browser launched on the dataset itself: its condition folder's folder is the root
    expect(aboveToRead("/d/Study/Gel B", ["/d/Study"])).toBe("/d/Study");
    // a library root is read too: its own listing then says it is no experiment (`conditionsAbove`)
    expect(aboveToRead("/d/Study", ["/d"])).toBe("/d");
    // the desktop app, the dataset granted as a root: the folder above it may not be read
    expect(aboveToRead("/Volumes/lab/Study", ["/Users/me", "/Volumes/lab/Study"])).toBeNull();
    expect(aboveToRead("/Users/me/Downloads/Set", ["/Users/me"])).toBeNull();
    expect(aboveToRead("/Users/me/Set", ["/Users/me"])).toBeNull();
    expect(aboveToRead(null, ["/d"])).toBeNull();
  });
});
