import { describe, expect, it } from "vitest";
import { dataNoteSentences, dataNoteWarnings } from "./dataNotes";
import { leftOutSentence, reasonAmong } from "./methodsLeftOut";

const note = (text: string, extra: Record<string, unknown> = {}) => ({
  code: "uncalibrated",
  text,
  ...extra,
});
const zOnly = {
  notes: [
    note(
      "a/s1.tif: no z calibration found in the file; assuming 1.0 µm per pixel on that axis",
      { axes: ["z"], read_um: { y: 0.124, x: 0.124 } },
    ),
  ],
};

describe("what a file lacks of its voxel size, said by axis (r31 real-data F1)", () => {
  it("says a file with its in-plane size and no z-step lacks the z-step, never the pixel size", () => {
    const summary = dataNoteWarnings(zOnly)[0]!.summary;
    expect(summary).toBe(
      "1 file with no z-step (the in-plane size, 0.124 µm, was read): depths, volumes and lengths along z are in slices",
    );
    const [methods] = dataNoteSentences(zOnly);
    expect(methods).toContain(
      "recorded no z-step (the in-plane size, 0.124 µm, was read)",
    );
    expect(methods).toContain("lengths and areas in the image plane are in µm");
    expect(methods).not.toContain("no pixel size");
  });

  it("says the in-plane size was given when the user gave it for the run, never read (r35 real-data N1)", () => {
    const given = (size: number) =>
      note("a/s1.tif: no z calibration found in the file", { axes: ["z"], read_um: {}, given_um: { y: size, x: size } });
    expect(dataNoteWarnings({ notes: [given(0.5)] })[0]!.summary).toContain("(the in-plane size, 0.5 µm, was given)");
    expect(dataNoteSentences({ notes: [given(0.5)] })[0]).toContain("recorded no z-step (the in-plane size, 0.5 µm, was given)");
    const both = { notes: [...zOnly.notes, given(0.5)] };
    expect(dataNoteWarnings(both)[0]!.summary).toContain("(the in-plane size, 0.124 and 0.5 µm, was read or given)");
  });

  it("keeps the pixel-size wording for a file lacking y and x, with or without the z-step", () => {
    const bare = {
      notes: [
        note("a/s1.tif: no y/x calibration found in the file", {
          axes: ["y", "x"],
          read_um: {},
        }),
      ],
    };
    expect(dataNoteWarnings(bare)[0]!.summary).toContain(
      "no pixel size: lengths, areas and densities are in pixels",
    );
    const all = {
      notes: [
        note("a/s1.tif: no z/y/x calibration found in the file", {
          axes: ["z", "y", "x"],
          read_um: {},
        }),
      ],
    };
    expect(dataNoteSentences(all)[0]).toContain(
      "recorded no pixel size or z-step",
    );
  });

  it("reads the axes of an older run's note from its text", () => {
    const old = {
      notes: [
        note(
          "a/s1.tif: no z calibration found in the file; assuming 1.0 µm per pixel on that axis",
        ),
      ],
    };
    expect(dataNoteWarnings(old)[0]!.summary).toBe(
      "1 file with no z-step (the in-plane size was read): depths, volumes and lengths along z are in slices",
    );
  });
});

describe("a stack left out beside its preview (r31 real-data F2, F4)", () => {
  const why =
    "taken by its name for a preview of s.oib, which is measured instead";
  it("says the stack is measured instead only when it is not left out too", () => {
    expect(reasonAmong(why, new Set(["p.png"]))).toBe(why);
    expect(reasonAmong(why, new Set(["p.png", "s.oib"]))).toBe(
      "taken by its name for a preview of s.oib",
    );
    expect(reasonAmong(undefined, new Set())).toBeUndefined();
  });

  it("letters the reasons of a list when one holds a semicolon, so none is read as the boundary between two", () => {
    const paths = ["/a/p.tif", "/a/q.png", "/a/r.png"];
    const said = leftOutSentence(paths, {
      "/a/p.tif":
        "could not be measured: a single picture, and this analysis measures z-stacks: choose one",
      "/a/q.png": "left out by you",
      "/a/r.png": "named as x.tif in another format",
    });
    expect(said).toContain(
      "(a) 1 could not be measured, a single picture, and this analysis measures z-stacks; choose one; (b) 1 by choice; (c) 1 named as x.tif in another format",
    );
  });
});
