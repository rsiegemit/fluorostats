import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import type { Analysis, Param } from "@/api/types";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { NO_PRESET } from "@/api/presets";
import { PRESET as PRESET_SETTING, PresetPicker, changedFromPreset, presetChange, withoutPreset } from "./PresetPicker";

const PRESET = { name: "preset", label: "Preset", help: "", kind: "choice", default: "none", choices: ["none", "dense_nuclei"], choice_labels: { none: "None", dense_nuclei: "Dense nuclei (spheroids)" }, advanced: false } as unknown as Param;
const THRESHOLD = { name: "threshold", label: "Signal threshold", help: "", kind: "choice", default: "otsu", choices: ["otsu", "consensus"], advanced: false } as unknown as Param;
const RADIUS = { name: "bg_radius_um", label: "Background correction radius", help: "", kind: "number", default: 0, advanced: true } as unknown as Param;
const ANALYSIS = {
  id: "quant3d",
  params: [PRESET, THRESHOLD, RADIUS],
  presets: { dense_nuclei: { label: "Dense nuclei (spheroids)", settings: { threshold: "consensus", bg_radius_um: 8 }, evidence: "chosen on MaCS", summary: "Tuned on CellTouch MaCS spheroids." } },
} as unknown as Analysis;

function Harness({ seen }: { seen: unknown[] }) {
  const [values, setValues] = useState<Record<string, unknown>>({ preset: "none", threshold: "otsu", bg_radius_um: 0 });
  return (
    <>
      <PresetPicker
        analysis={ANALYSIS}
        values={values}
        onApply={(set) => {
          seen.push(set);
          setValues({ ...values, ...set });
        }}
      />
      <button type="button" onClick={() => setValues({ ...values, bg_radius_um: 5 })}>
        edit
      </button>
    </>
  );
}

describe("PresetPicker", () => {
  it("fills every setting of the preset at once, says where it was chosen, and names a setting changed since", () => {
    const seen: unknown[] = [];
    render(<Harness seen={seen} />);
    const menu = screen.getByLabelText("Preset");
    expect(Array.from(menu.querySelectorAll("option")).map((o) => o.textContent)).toEqual(["None", "Dense nuclei (spheroids)"]);
    expect(screen.queryByText(/Tuned on/)).toBeNull();
    fireEvent.change(menu, { target: { value: "dense_nuclei" } });
    expect(seen).toEqual([{ preset: "dense_nuclei", threshold: "consensus", bg_radius_um: 8 }]);
    expect(screen.getByText(/^It fills 2 settings below; each stays editable\./)).toBeInTheDocument();
    // where it was chosen sits one line down, behind "About this preset"
    expect(screen.getByText("About this preset")).toBeInTheDocument();
    expect(screen.getByText(/^Tuned on CellTouch MaCS spheroids\.$/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "edit" }));
    expect(screen.getByText(/Changed since: Background correction radius\./)).toBeInTheDocument();
    fireEvent.change(menu, { target: { value: "none" } });
    expect(seen.at(-1)).toEqual({ threshold: "otsu", bg_radius_um: 0, preset: "none" });  // None puts what it filled back to the defaults
  });

  // "fills 11 settings" beside "After changing 7 settings": the note says how many of the 11 differ from the defaults
  it("says how many of the settings it fills differ from the defaults, when some already match", () => {
    const some = { ...ANALYSIS, presets: { dense_nuclei: { ...ANALYSIS.presets!.dense_nuclei!, settings: { threshold: "otsu", bg_radius_um: 8 } } } };
    render(<PresetPicker analysis={some} values={{ preset: "dense_nuclei" }} onApply={() => {}} />);
    expect(screen.getByText(/^It fills 2 settings below, 1 of them different from the defaults; each stays editable\./)).toBeInTheDocument();
  });

  it("shows nothing for an analysis without presets, and the form leaves the preset setting to it", () => {
    const { container } = render(<PresetPicker analysis={{ ...ANALYSIS, presets: {} }} values={{}} onApply={() => {}} />);
    expect(container).toBeEmptyDOMElement();
    expect(withoutPreset(ANALYSIS.params).map((p) => p.name)).toEqual(["threshold", "bg_radius_um"]);
    expect(changedFromPreset(ANALYSIS, { preset: "none", threshold: "li" })).toEqual([]);
    expect(changedFromPreset(ANALYSIS, { preset: "dense_nuclei", threshold: "li", bg_radius_um: 8 })).toEqual(["threshold"]);
  });
});

interface PresetCases {
  setting: string;
  none: string;
  presets: Record<string, Record<string, unknown>>;
  defaults: Record<string, unknown>;
  cases: { values: Record<string, unknown>; to: string; expect: Record<string, unknown> }[];
}
const shared = JSON.parse(readFileSync(resolve(__dirname, "../../../tests/preset_values_cases.json"), "utf8")) as PresetCases;

describe("presetChange, as the shared cases read it (presets.chosen_values)", () => {
  it("puts what the current preset filled back to its default, then fills the new one's", () => {
    expect([PRESET_SETTING, NO_PRESET]).toEqual([shared.setting, shared.none]);
    for (const c of shared.cases) expect([c, { ...c.values, ...presetChange(c.values, c.to, shared.presets, shared.defaults) }]).toEqual([c, c.expect]);
  });
});
