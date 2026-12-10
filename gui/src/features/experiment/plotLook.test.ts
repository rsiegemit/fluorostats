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
  it("quote a name holding a comma or a quote, and only scale when the conditions are not known yet", () => {
    // every condition is listed in its board colour: none is left to the library's palette
    expect(plotLook(["A, B", "x=y", 'say "hi"'], "parent", paper)).toMatchObject({
      plot_order: '"A, B", x=y, "say ""hi"""',
      plot_colors: '"A, B"=#100001, x=y=#100002, "say ""hi"""=#100003',
    });
    expect(plotLook(["A"], "filename", paper)).toEqual({ plot_percent: true });
    expect(plotLook([], "parent", paper)).toEqual({ plot_percent: true });
  });
});
