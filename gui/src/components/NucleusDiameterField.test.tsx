import { act, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { api } from "@/api/client";
import type { Analysis, Param } from "@/api/types";
import { diameterRequest } from "@/features/analyze/requests";
import { setPixelUnits } from "@/lib/metrics";
import { PresetPicker, changedFromPreset, withoutPreset } from "./PresetPicker";
import type { DiameterEstimate } from "./NucleusDiameterField";

const param = (name: string, label: string, extra: object = {}) => ({ name, label, help: "", kind: "number", default: 0, advanced: true, ...extra }) as unknown as Param;
const PRESET = { name: "preset", label: "Preset", help: "", kind: "choice", default: "none", choices: ["none", "dense_nuclei"], choice_labels: { none: "None", dense_nuclei: "Dense nuclei (spheroids)" }, advanced: false } as unknown as Param;
const DIAMETER = param("nucleus_diameter_um", "Nucleus diameter", { default: null, unit: "µm", lowest: 0, lowest_open: true, needs: "preset=dense_nuclei", advanced: false });
const RADIUS = param("bg_radius_um", "Background correction radius", { unit: "µm" });
const SPECKS = param("min_size_um3", "Ignore specks smaller than (volume)", { unit: "µm³" });
const ANALYSIS = {
  id: "quant3d",
  params: [PRESET, DIAMETER, RADIUS, SPECKS, param("channel", "Channel"), param("threshold_scale", "Scale")],
  preview_fields: ["time_points", "pixel_size_um", "channel", "bg_radius_um", "min_size_um3"],
  presets: {
    dense_nuclei: { label: "Dense nuclei (spheroids)", settings: { threshold_scale: 1, bg_radius_um: 8, min_size_um3: 50, local_block_um: 0 }, evidence: "", summary: "Tuned on spheroids.", diameter_um: 12.3, scales: { bg_radius_um: 1, min_size_um3: 3, local_block_um: 1 } },
  },
} as unknown as Analysis;

function Harness({ seen, estimate, start = "dense_nuclei" }: { seen: unknown[]; estimate?: DiameterEstimate; start?: string }) {
  const [values, setValues] = useState<Record<string, unknown>>({ preset: start, nucleus_diameter_um: null, threshold_scale: 1, bg_radius_um: 8, min_size_um3: 50, local_block_um: 0 });
  return (
    <PresetPicker
      analysis={ANALYSIS}
      values={values}
      estimate={estimate}
      onApply={(set) => {
        seen.push(set);
        setValues((v) => ({ ...v, ...set }));
      }}
    />
  );
}

const box = () => screen.getByLabelText("Nucleus diameter (µm)");
const type = (text: string) => {
  fireEvent.change(box(), { target: { value: text } });
  fireEvent.keyDown(box(), { key: "Enter" });
};

afterEach(() => {
  vi.unstubAllGlobals();
  setPixelUnits(false);
});

describe("the nucleus diameter under a preset chosen at a nucleus size", () => {
  it("fills the preset's size-dependent values scaled to it, puts the preset's own back when cleared, and says which it sets", () => {
    const seen: unknown[] = [];
    render(<Harness seen={seen} />);
    expect(screen.getByText("Empty keeps the preset's values, chosen on nuclei of 12.3 µm: background correction radius 8 µm and ignore specks smaller than 50 µm³.")).toBeInTheDocument();
    type("24.6");
    // a step left off (local threshold 0) stays off and goes unsaid
    expect(seen.at(-1)).toEqual({ nucleus_diameter_um: 24.6, bg_radius_um: 16, min_size_um3: 400, local_block_um: 0 });
    expect(screen.getByText("Sets background correction radius 16 µm and ignore specks smaller than 400 µm³.")).toBeInTheDocument();
    // the scaled values are the preset's at this diameter, not changes to it
    expect(screen.queryByText(/Changed since/)).toBeNull();
    type("");
    fireEvent.blur(box());
    expect(seen.at(-1)).toEqual({ nucleus_diameter_um: null, bg_radius_um: 8, min_size_um3: 50, local_block_um: 0 });
    type("0");
    expect(box()).toHaveValue("");  // a diameter is above 0: refused, the box as it was
  });

  it("is reset by another preset, shows only under one chosen at a nucleus size, and is left out of the form below", () => {
    const seen: unknown[] = [];
    render(<Harness seen={seen} />);
    type("20");
    fireEvent.change(screen.getByLabelText("Preset"), { target: { value: "none" } });
    expect(seen.at(-1)).toMatchObject({ preset: "none", nucleus_diameter_um: null, bg_radius_um: 0, min_size_um3: 0 });
    expect(screen.queryByLabelText("Nucleus diameter (µm)")).toBeNull();
    expect(withoutPreset(ANALYSIS.params).map((p) => p.name)).toEqual(["bg_radius_um", "min_size_um3", "channel", "threshold_scale"]);
  });

  it("compares the preset's values at the diameter given", () => {
    const at = { preset: "dense_nuclei", nucleus_diameter_um: 24.6, threshold_scale: 1, bg_radius_um: 16, min_size_um3: 400 };
    expect(changedFromPreset(ANALYSIS, at)).toEqual([]);
    expect(changedFromPreset(ANALYSIS, { ...at, bg_radius_um: 8 })).toEqual(["bg_radius_um"]);
    expect(changedFromPreset(ANALYSIS, { ...at, nucleus_diameter_um: null })).toEqual(["bg_radius_um", "min_size_um3"]);
  });
});

describe("estimating the nucleus diameter from the open image", () => {
  const estimateOn = (inPixels: boolean) => () => api.nucleusDiameter(diameterRequest(ANALYSIS, { channel: 1, bg_radius_um: 8 }, "/d/a.tif", inPixels)).then((r) => r.diameter_um);

  it("sends the stack as the preview reads it, says it is measuring, and fills the field with the result", async () => {
    let answer: (r: Response) => void = () => {};
    const fetch = vi.fn(() => new Promise<Response>((done) => (answer = done)));
    vi.stubGlobal("fetch", fetch);
    const seen: unknown[] = [];
    render(<Harness seen={seen} estimate={estimateOn(false)} />);
    const button = screen.getByRole("button", { name: "Estimate from this image" });
    fireEvent.click(button);
    expect(button).toHaveAttribute("aria-busy", "true");
    expect(screen.getByText("Measuring the nuclei…")).toHaveAttribute("aria-live", "polite");
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("/api/preview/nucleus-diameter");
    expect(JSON.parse(String(init.body))).toEqual({ path: "/d/a.tif", kind: "quant3d", in_pixels: false, channel: 1 });
    await act(async () => answer(new Response(JSON.stringify({ diameter_um: 24.63, in_pixels: false }))));
    // a step left off (local threshold 0) stays off and goes unsaid
    expect(seen.at(-1)).toEqual({ nucleus_diameter_um: 24.6, bg_radius_um: 16, min_size_um3: 400, local_block_um: 0 });
    expect(box()).toHaveValue("24.6");
    expect(screen.getByText("Estimated from this image: 24.6 µm.")).toBeInTheDocument();
    type("20");
    expect(screen.queryByText(/Estimated from this image/)).toBeNull();  // a diameter typed is not the one estimated
  });

  it("says a refusal in words beside the field, the values left as they were", async () => {
    const detail = "the file does not say its pixel size, so its nuclei cannot be measured in µm: give the pixel size and z-step it was imaged at";
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ detail }), { headers: { "X-Refusal-As-Answer": "422" } })));
    const seen: unknown[] = [];
    render(<Harness seen={seen} estimate={estimateOn(false)} />);
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Estimate from this image" })));
    expect(screen.getByText(`T${detail.slice(1)}.`)).toHaveAttribute("aria-live", "polite");
    expect(seen).toEqual([]);
  });

  it("measures an uncalibrated stack in pixels while its units show so", async () => {
    setPixelUnits(true);
    const fetch = vi.fn(async () => new Response(JSON.stringify({ diameter_um: 30, in_pixels: true })));
    vi.stubGlobal("fetch", fetch);
    render(<Harness seen={[]} estimate={estimateOn(true)} />);
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Estimate from this image" })));
    expect(JSON.parse(String((fetch.mock.calls[0] as unknown as [string, RequestInit])[1].body))).toMatchObject({ in_pixels: true });
    expect(screen.getByLabelText("Nucleus diameter (px)")).toHaveValue("30");
    expect(screen.getByText("Estimated from this image: 30 px.")).toBeInTheDocument();
  });

  it("says why it is not estimated where no image is open, the button disabled", () => {
    render(<Harness seen={[]} estimate="Open one of the stacks in Explore to estimate it from the image." />);
    expect(screen.getByRole("button", { name: "Estimate from this image" })).toBeDisabled();
    expect(screen.getByText("Open one of the stacks in Explore to estimate it from the image.")).toBeInTheDocument();
  });
});
