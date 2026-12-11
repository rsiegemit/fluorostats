import { describe, expect, it } from "vitest";
import { plotLook } from "./useSubmitRun";

const paper = ["#100001", "#100002", "#100003", "#100004", "#100005", "#100006", "#grey00", "#100007", "#100008", "#100009", "#100010", "#100011", "#100012"];

describe("a folder run's own plots", () => {
  it("draw its conditions in the board's order and colours, and fractions in %", () => {
    // Regression (H3): the quant plots were in the library's rainbow, fractions on a 0–1 axis
    const names = ["GelMA 1D", "GelMA 7D", "GelMA 14D", "B", "C", "D", "E"];
    expect(plotLook(names, "parent", paper)).toEqual({
      plot_order: names.join(", "),
      plot_colors: "GelMA 1D=#100001, GelMA 7D=#100002, GelMA 14D=#100003, B=#100004, C=#100005, D=#100006, E=#100007",
      plot_percent: true,
    });
  });
  it("put a base before its doses, as the board orders a series", () => {
    // Regression (W38): the plots drew GelMA last, in the fourth colour, while the board drew it first in the first
    expect(plotLook(["ALMA 0.5%", "ALMA 1%", "ALMA 1.5%", "GelMA"], "parent", paper)).toEqual({
      plot_order: "GelMA, ALMA 0.5%, ALMA 1%, ALMA 1.5%",
      plot_colors: "GelMA=#100001, ALMA 0.5%=#100002, ALMA 1%=#100003, ALMA 1.5%=#100004",
      plot_percent: true,
    });
  });
  it("leave out a name that cannot be listed, and only scale when the conditions are not known yet", () => {
    // the unlistable name still holds its colour, so C keeps the board's second colour
    expect(plotLook(["A, B", "C"], "parent", paper)).toMatchObject({ plot_order: "C", plot_colors: "C=#100002" });
    expect(plotLook(["A"], "filename", paper)).toEqual({ plot_percent: true });
    expect(plotLook([], "parent", paper)).toEqual({ plot_percent: true });
  });
});
