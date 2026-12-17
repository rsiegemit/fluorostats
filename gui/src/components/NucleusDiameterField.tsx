// The Nucleus diameter under a preset chosen at a nucleus size (`AnalysisPreset.diameter_um`): a diameter fills the
// preset's size-dependent settings scaled to it (`presetScaling`), empty puts its own back; estimated from the open image
// where there is one. Self-contained: `PresetPicker` mounts it in one line under its menu.

import { useEffect, useState } from "react";
import type { Analysis } from "@/api/types";
import { DIAMETER, type AnalysisPreset } from "@/api/presets";
import { listed, sig3 } from "@/lib/format";
import { shownUnits } from "@/lib/metrics";
import { scaledNames, scaledSettings } from "@/lib/presetScaling";
import { Button } from "./Button";
import { Field, useFieldDescription } from "./Field";
import type { SettingValues } from "./settingsModel";
import form from "./Form.module.css";
import s from "./NucleusDiameterField.module.css";

/** How the diameter is estimated: the request on the open image (its diameter, in the units the field shows), or why it
    cannot be here. */
export type DiameterEstimate = (() => Promise<number>) | string;

/** A diameter as the field fills it from an estimate: to 0.1, finer than nuclei differ. */
const tenth = (d: number) => Math.round(d * 10) / 10;
/** "Ignore specks smaller than (volume)" → "ignore specks smaller than": its unit says which. */
const inSentence = (label: string) => label.replace(/\s*\([^)]*\)$/, "").replace(/^./, (c) => c.toLowerCase());
/** An engine's refusal as a sentence of its own. */
const sentence = (text: string) => `${text.charAt(0).toUpperCase()}${text.slice(1)}${/[.?!]$/.test(text) ? "" : "."}`;

/** The diameter box: commits on Enter or blur, empty as none; a value that is no diameter (0, text) reverts. */
function DiameterInput({ id, value, unit, label, onCommit }: { id: string; value: number | null; unit: string; label: string; onCommit: (d: number | null) => void }) {
  const shown = value === null ? "" : String(value);
  const [text, setText] = useState(shown);
  const describedBy = useFieldDescription();
  useEffect(() => setText(shown), [shown]);
  const commit = () => {
    const d = Number(text);
    const next = text.trim() === "" ? null : d > 0 && Number.isFinite(d) ? d : undefined;
    if (next === undefined) setText(shown);
    else if (next !== value) onCommit(next);
  };
  return (
    <span className={form.number}>
      <input id={id} inputMode="decimal" value={text} aria-label={label} aria-describedby={describedBy} onChange={(e) => setText(e.target.value)} onBlur={commit} onKeyDown={(e) => e.key === "Enter" && commit()} />
      <span className={form.unit}>{unit}</span>
    </span>
  );
}

export function NucleusDiameterField({ analysis, preset, values, onApply, estimate }: { analysis: Analysis; preset: AnalysisPreset; values: SettingValues; onApply: (set: SettingValues) => void; estimate?: DiameterEstimate }) {
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState("");
  const param = analysis.params.find((p) => p.name === DIAMETER)!;
  const diameter = typeof values[DIAMETER] === "number" ? (values[DIAMETER] as number) : null;
  const names = scaledNames(preset);
  const apply = (d: number | null) => {
    const at = scaledSettings(preset, d);
    onApply({ [DIAMETER]: d, ...Object.fromEntries(names.map((n) => [n, at[n]])) });
  };
  const run = async () => {
    if (typeof estimate !== "function") return;
    setBusy(true);
    setSaid("");
    try {
      const d = tenth(await estimate());
      apply(d);
      setSaid(`Estimated from this image: ${d} ${shownUnits("µm")}.`);
    } catch (e) {
      setSaid(sentence(e instanceof Error ? e.message : String(e)));
    }
    setBusy(false);
  };
  const at = scaledSettings(preset, diameter);
  // a step the preset leaves off (0) stays off at any diameter: nothing to say of it
  const sets = names.filter((n) => at[n] !== 0).map((n) => {
    const p = analysis.params.find((q) => q.name === n);
    return `${inSentence(p?.label ?? n)} ${sig3(at[n] as number)}${p?.unit ? ` ${shownUnits(p.unit)}` : ""}`;
  });
  const unit = shownUnits(param.unit ?? "µm");
  const id = `setting-${DIAMETER}`;
  return (
    <div className={s.diameter} aria-busy={busy || undefined}>
      <Field label={param.label} help={param.help} htmlFor={id}>
        {/* a diameter typed is no longer the one estimated */}
        <DiameterInput id={id} value={diameter} unit={unit} label={`${param.label} (${unit})`} onCommit={(d) => {
            setSaid("");
            apply(d);
          }}
        />
      </Field>
      <p className={s.note}>
        {diameter === null ? `Empty keeps the preset's values, chosen on nuclei of ${preset.diameter_um} µm: ` : "Sets "}
        {`${listed(sets)}.`}
      </p>
      <div className={s.estimate}>
        <Button size="sm" loading={busy} disabled={typeof estimate !== "function"} aria-describedby={`${id}-said`} onClick={() => void run()}>
          Estimate from this image
        </Button>
        <span id={`${id}-said`} className={s.note} aria-live="polite">
          {typeof estimate === "string" ? estimate : busy ? "Measuring the nuclei…" : said}
        </span>
      </div>
    </div>
  );
}
