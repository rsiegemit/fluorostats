import { describe, expect, it } from "vitest";
import { dataNoteWarnings, unitsSaid } from "./dataNotes";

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
