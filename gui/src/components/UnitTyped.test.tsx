import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { Param } from "@/api/types";
import { SettingsForm } from "./SettingsForm";

const BG = { name: "bg_radius", label: "Uneven background correction", help: "", kind: "integer", default: 0, min: 0, max: 100, unit: "px", advanced: false } as unknown as Param;
const BGUM = { name: "bg_radius_um", label: "Background correction radius", help: "", kind: "number", default: 0, min: 0, max: 50, step: 0.5, unit: "µm", advanced: false } as unknown as Param;
const menu = () => screen.getByRole("combobox", { name: "Background correction radius unit" }) as HTMLSelectElement;
const box = () => screen.getByLabelText("Background correction radius value");

/** The form with the radius in µm, a value typed into its box and committed; what the form set, in order. */
function type(text: string, values: Record<string, unknown> = { bg_radius: 0, bg_radius_um: 8 }) {
  cleanup();
  const seen: unknown[] = [];
  render(<SettingsForm params={[BG, BGUM]} values={values} onChange={(n, v) => seen.push([n, v])} />);
  fireEvent.focus(box());
  fireEvent.change(box(), { target: { value: text } });
  fireEvent.blur(box());
  return seen;
}

describe("a unit typed after the number of a size", () => {
  it("is the row's other unit chosen, with the number as typed and the first cleared", () => {
    expect(type("12 px")).toEqual([["bg_radius", 12], ["bg_radius_um", 0]]);
    expect(type("12px")).toEqual([["bg_radius", 12], ["bg_radius_um", 0]]);
    expect(type("40 pixels")).toEqual([["bg_radius", 40], ["bg_radius_um", 0]]);
  });

  it("is kept when it is the row's own unit", () => {
    expect(type("9.5 µm")).toEqual([["bg_radius_um", 9.5]]);
    expect(type("9.5 um")).toEqual([["bg_radius_um", 9.5]]);
  });

  it("is refused, the value kept, when it names no unit of the row", () => {
    expect(type("12 furlongs")).toEqual([]);
    expect(box()).toHaveValue("8");
  });

  it("changes nothing for a plain number, as before", () => {
    expect(type("6")).toEqual([["bg_radius_um", 6]]);
  });

  it("is said both ways: from voxels to µm too", () => {
    const seen: unknown[] = [];
    render(<SettingsForm params={[BG, BGUM]} values={{ bg_radius: 12, bg_radius_um: 0 }} onChange={(n, v) => seen.push([n, v])} />);
    expect(menu()).toHaveValue("px");
    fireEvent.focus(box());
    fireEvent.change(box(), { target: { value: "3 µm" } });
    fireEvent.blur(box());
    expect(seen).toEqual([["bg_radius_um", 3], ["bg_radius", 0]]);
  });
});
