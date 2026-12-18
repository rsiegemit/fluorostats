import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { Param } from "@/api/types";
import type { Calibration } from "@/lib/calibration";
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

// a size with no pixel counterpart (Live/Dead's background radius) has no unit menu, but a unit typed after its number is as good
const VOL = { name: "min_vol", label: "Smallest object", help: "", kind: "number", default: 0, min: 0, max: 500, step: 1, unit: "µm³", advanced: false } as unknown as Param;

/** The row alone, a value typed into its box and committed; what the form set, in order. */
function typeAlone(param: Param, text: string, calibration?: Calibration | null) {
  cleanup();
  const seen: unknown[] = [];
  render(<SettingsForm params={[param]} values={{ [param.name]: 8 }} onChange={(n, v) => seen.push([n, v])} calibration={calibration} />);
  const field = screen.getByLabelText(`${param.label} value`);
  fireEvent.focus(field);
  fireEvent.change(field, { target: { value: text } });
  fireEvent.blur(field);
  return seen;
}

describe("a unit typed after the number of a row with only one unit", () => {
  it("is kept when it is the row's own unit, however it is spelt", () => {
    for (const text of ["20 µm", "20µm", "20 um", "20 µM"]) expect(typeAlone(BGUM, text), text).toEqual([["bg_radius_um", 20]]);
    expect(typeAlone(VOL, "30 um³")).toEqual([["min_vol", 30]]);
  });

  it("is worked out in the row's unit when it is pixels and the pixel size is known", () => {
    expect(typeAlone(BGUM, "12 px", { xy: 0.5, z: null })).toEqual([["bg_radius_um", 6]]);
    expect(typeAlone(VOL, "64 voxels", { xy: 0.5, z: 2 })).toEqual([["min_vol", 32]]);
  });

  it("is refused with the reason said in the track's place when pixels have no size to be worked out with, or the word is no unit", () => {
    for (const [param, text, calibration] of [[BGUM, "12 px", null], [VOL, "64 voxels", { xy: 0.5, z: null }], [BGUM, "12 furlongs", { xy: 0.5, z: 2 }], [BGUM, "twelve", null]] as const) {
      expect(typeAlone(param, text, calibration), text).toEqual([]);
      const field = screen.getByLabelText(`${param.label} value`);
      expect(field).toHaveValue("8");
      expect(screen.getByText(`Type a number in ${param.unit}`)).toBeInTheDocument();
    }
    // entering the box again takes the sentence back, and the track
    typeAlone(BGUM, "twelve");
    fireEvent.focus(screen.getByLabelText("Background correction radius value"));
    expect(screen.queryByText("Type a number in µm")).not.toBeInTheDocument();
    expect(screen.getByRole("slider", { name: "Background correction radius" })).toBeInTheDocument();
  });

  // a screen reader hears the box invalid and the sentence with it, and the sentence is scrolled clear of the panel's foot
  it("marks the box invalid and described by the sentence while it shows, and scrolls the sentence into view", () => {
    const scrolled = vi.fn();
    Element.prototype.scrollIntoView = scrolled;
    typeAlone(BGUM, "12 furlongs");
    const field = screen.getByLabelText("Background correction radius value");
    const sentence = screen.getByText("Type a number in µm");
    expect(field).toHaveAttribute("aria-invalid", "true");
    expect(field.getAttribute("aria-describedby")!.split(" ")).toContain(sentence.id);
    expect(scrolled).toHaveBeenCalledWith({ block: "nearest" });
    fireEvent.focus(field);
    expect(field).not.toHaveAttribute("aria-invalid");
    expect(field.getAttribute("aria-describedby") ?? "").not.toContain("refused");
  });
});
