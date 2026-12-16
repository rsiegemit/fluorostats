import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { dataNoteWarnings, recordNoteLines, unitsSaid } from "./dataNotes";
import { inInterfaceWords, takeSettingLabels } from "./flagWords";

// Regression (r27 N28): the board said "only two values" for label images too; each kind is worded from its note's fields
describe("channels read as a mask, by kind", () => {
  const two = (f: string) => ({ code: "read_as_mask", low: 0, high: 255, text: `${f}: this channel holds only two values (0 and 255): it was read as a mask.` });
  const label = (f: string) => ({ code: "read_as_mask", ids: 2, text: `${f}: this channel looks like a label image (whole numbers from 0 to 2): it was read as a mask.` });
  const said = (...notes: object[]) => dataNoteWarnings({ notes })[0]!.summary;
  it("says two values for two-valued channels", () => expect(said(two("a/1.tif"), two("a/2.tif"))).toBe("2 files with a channel of only two values: read as a mask, measured as given and not thresholded"));
  it("says a label image for label channels", () => expect(said(label("a/1.tif"))).toBe("1 file with a channel that is a label image: read as a mask, measured as given and not thresholded"));
  it("says both when the files carry both", () => expect(said(two("a/1.tif"), label("b/2.tif"), label("b/3.tif"))).toBe("3 files with a channel of only two values or a label image: read as a mask, measured as given and not thresholded"));
});

// Regression (r27 N24): the footer question named no unit for files whose size is in one the program does not read
describe("the length units files carry that the program does not read", () => {
  it("names one unit", () => expect(unitsSaid(["furlong", "furlong"])).toBe(" (its length unit 'furlong' is not one this program reads)"));
  it("names several, each once", () => expect(unitsSaid(["furlong", "cubit, furlong"])).toBe(" (their length units 'furlong' and 'cubit' are not ones this program reads)"));
  it("names none when no file carries one", () => expect(unitsSaid([])).toBe(""));
});

// Regression (r33 synthetic N43): the engine's "is this the right channel?" reached Explore and the log, not the board, Tables or the Record
describe("a channel read as a label image that may be the wrong channel", () => {
  const asks = (f: string) => ({ code: "read_as_mask", ids: 3, right_channel: true, text: `${f}: this channel was read as a label image, as asked: nearly every pixel is a labelled object: is this the right channel?` });
  const fine = (f: string) => ({ code: "read_as_mask", ids: 3, right_channel: false, text: `${f}: this channel was read as a label image, as asked (each object numbered): every pixel above 0 is foreground.` });
  const run = { notes: [asks("Ctrl/a.tif"), asks("Ctrl/b.tif"), fine("Drug/c.tif")] };
  it("is a warning of its own on the board, naming the files and keeping the question", () => {
    const warnings = dataNoteWarnings(run).map((w) => w.summary);
    expect(warnings).toEqual([
      "2 files (Ctrl/a.tif and Ctrl/b.tif) read as a label image, as asked, but nearly every pixel is foreground or the values do not look like numbered objects: is this the right channel?",
      "1 file with a channel that is a label image: read as a mask, measured as given and not thresholded",
    ]);
  });
  it("is said once in the Record, with its files, and ends on the question", () => {
    const [line] = recordNoteLines(run);
    expect(line).toMatch(/^2 files \(Ctrl\/a\.tif and Ctrl\/b\.tif\) read as a label image.*: is this the right channel\?$/);
  });
  it("is no warning for a channel the engine does not question", () => expect(dataNoteWarnings({ notes: [fine("a/1.tif")] }).map((w) => w.summary)).toEqual(["1 file with a channel that is a label image: read as a mask, measured as given and not thresholded"]));
  // r35 synthetic N49: with both Live/Dead switches on and only the dead one wrong, the question named no channel
  it("names the channel the note names, when it does", () => {
    const dead = (f: string) => ({ ...asks(f), channel: "dead" });
    const [warning] = dataNoteWarnings({ notes: [dead("a/1.tif"), dead("a/2.tif")] }).map((w) => w.summary);
    expect(warning).toMatch(/: is the dead channel the right one\?$/);
  });
  it("is a warning for a mask file too, whatever the other notes say", () => expect(dataNoteWarnings({ notes: [asks("a/1.tif")] })).toHaveLength(1));
});

// Regression (r33 synthetic N44): a Live/Dead hint named "seg.live_is_labels" in Explore and a switch the analysis does not have on the board
describe("the hint to turn on a label switch", () => {
  const catalog = [{ params: [
    { name: "live_is_labels", label: "The live channel is a label image", kind: "boolean", group: "seg" },
    { name: "dead_is_labels", label: "The dead channel is a label image", kind: "boolean", group: "seg" },
    { name: "min_size", label: "Ignore specks smaller than", kind: "number", group: "seg" },
  ] }];
  const hint = (f: string, sw: string) => ({ code: "looks_like_labels", ids: 4, switch: sw, text: `${f}: this channel looks like a label image (whole numbers from 0 to 4, each in regions of its own) but was measured as a picture; if it is one, say so (${sw}).` });
  beforeEach(() => takeSettingLabels(catalog));
  afterEach(() => takeSettingLabels([]));
  it("names each channel's switch by its interface label in Explore's text", () => {
    expect(inInterfaceWords("if it is one, say so (seg.live_is_labels).")).toBe("if it is one, say so (the switch “The live channel is a label image”).");
    expect(inInterfaceWords("if it is one, say so (seg.dead_is_labels).")).toBe("if it is one, say so (the switch “The dead channel is a label image”).");
    // any other setting of a group is said by its label, without "the switch" (r38 app-real)
    expect(inInterfaceWords("set seg.min_size to 3")).toBe("set “Ignore specks smaller than” to 3");
  });
  it("names the switch of the channel the note is about on the board, from the note's field", () => {
    const live = dataNoteWarnings({ notes: [hint("a/1.tif", "seg.live_is_labels"), hint("a/2.tif", "seg.live_is_labels")] })[0]!;
    expect(live.summary).toBe("2 files with a channel that looks like a label image, measured as a picture: if it is one, turn on the switch “The live channel is a label image”");
    expect(live.detail).not.toContain("seg.");
    const both = dataNoteWarnings({ notes: [hint("a/1.tif", "seg.live_is_labels"), hint("a/1.tif", "seg.dead_is_labels")] })[0]!;
    expect(both.summary).toContain("turn on the switch “The live channel is a label image” or the switch “The dead channel is a label image”");
  });
  it("names the one switch of an analysis with a single channel", () => {
    const [warning] = dataNoteWarnings({ notes: [hint("a/1.tif", "--channel-is-labels")] });
    expect(warning!.summary).toBe("1 file with a channel that looks like a label image, measured as a picture: if it is one, turn on the switch “The channel is a label image”");
  });
});
