import { useState } from "react";
import type { Param } from "@/api/types";
import type { Calibration } from "@/lib/calibration";
import { shownUnits } from "@/lib/metrics";
import { switchUnit, typedSize, unitInForce, unitOfWord, type Unit, type UnitPair } from "@/lib/unitPairs";
import { UnitSelect } from "./Form";
import { Slider } from "./Slider";
import { bounds, limitsOf, openOf, zeroLabelOf, type SettingValues } from "./settingsModel";

interface UnitRowProps {
  pair: UnitPair;
  px: Param;
  um: Param;
  values: SettingValues;
  onChange: (name: string, value: unknown) => void;
  /** Both of a unit's settings at once: set one after the other, the second would overwrite the first in a form that holds its values whole. */
  onApply: (set: SettingValues) => void;
  /** The pixel size and z-step known, so choosing the other unit keeps the size's meaning (`switchUnit`). */
  calibration?: Calibration | null;
}

/** One size the command takes in pixels or in µm (a `UnitPair`) as one row: the slider of the unit in force, and the unit
    to choose beside its value. Both settings stay in the form's values; choosing a unit sets the one and clears the other
    where it would still apply (`switchUnit`), converting the size where the pixel size is known. One help for both units: the µm setting's. On files with no pixel size both units read as pixels, so there is none to choose. */
export function UnitRow({ pair, px, um, values, onChange, onApply, calibration }: UnitRowProps) {
  // with both at 0 (off) the person's choice stands; the first is the sample's own unit
  const [chosen, setChosen] = useState<Unit>("um");
  const unit = unitInForce(pair, values) ?? chosen;
  const p = unit === "um" ? um : px;
  const named = pair.named === "um" ? um : px;
  const held = values[p.name];
  const v = typeof held === "number" ? held : Number(p.default ?? 0);
  const [lo, hi] = bounds(p, v);
  const units = { px: shownUnits(px.unit ?? ""), um: shownUnits(um.unit ?? "") };
  const choose = (to: Unit) => {
    setChosen(to);
    onApply(switchUnit(pair, to, values, { px, um }, calibration));
  };
  // a unit typed after the number ("12 px" in a µm box) is the row's other unit chosen, with the number as typed
  const typedUnit = (word: string, n: number): boolean | "own" => {
    const to = unitOfWord(word);
    if (to === null) return false;
    if (to === unit) return "own";
    setChosen(to);
    onApply(typedSize(pair, to, n, { px, um }));
    return true;
  };
  // on files with no pixel size the µm setting reads in pixels (`shownUnits`): both are then pixels (a count, or an area at 1 µm
  // per pixel), one thing to say, never a choice between "px" and "px²"
  const pixelsOnly = units.px === units.um || units.um !== (um.unit ?? "");
  const menu =
    pixelsOnly ? undefined : (
      <UnitSelect aria-label={`${named.label} unit`} value={unit} onChange={(e) => choose(e.target.value as Unit)}>
        <option value="px">{units.px}</option>
        <option value="um">{units.um}</option>
      </UnitSelect>
    );
  return (
    <Slider
      id={`setting-${p.name}`}
      label={named.label}
      heading={named.label}
      help={um.help}
      value={v}
      onChange={(x) => onChange(p.name, x)}
      min={lo}
      max={hi}
      limits={limitsOf(p)}
      open={openOf(p)}
      step={p.step}
      unit={units[unit]}
      unitControl={menu}
      integer={p.kind === "integer"}
      zeroLabel={zeroLabelOf(p)}
      acceptWord={menu ? typedUnit : undefined}
    />
  );
}
