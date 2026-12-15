// The Methods paragraph of the current settings: the panel's settings as the
// record a run of them would write (run_config.json's shape), described by the
// same generator a finished run's Record uses (`methodsParagraph`).

import { type Analysis, ROLE } from "@/api/types";
import type { SettingValues } from "@/components";
import { manifestPart, previewTakes } from "@/lib/settingsRequest";
import { channelUsed } from "@/lib/channelName";
import { asFinite, basename } from "@/lib/format";
import { byPositionOf } from "./labels";
import { isProfile, type PreviewResult } from "./usePreview";

export interface MethodsContext {
  /** The open stack's channel names, by index. */
  channelNames: string[];
  /** The blank (no-dye) stack in effect, or null for none. */
  blank: string | null;
  /** The several blanks averaged slice by slice, when the preview averages them: they replace `blank`. */
  blanks?: readonly string[];
  /** fluorostats version, when known. */
  version: string | null;
  /** The newest preview: what the server ran with that the settings do not say (AUC windows, R² threshold, grid). */
  result: PreviewResult | null;
  /** The open stack, when it records no pixel size: it is measured in pixels, as a run of it would note. */
  uncalibrated?: string | null;
  /** The axes it lacks a size for (its `missing_axes`); y and x when not given. */
  missingAxes?: readonly string[];
  /** The open stack's z slices, when known: one is a single plane, which a run records (`n_slices`) and Methods says. */
  slices?: number | null;
}

/** The loader's note on a stack lacking a size on `axes` (`io._record_calibration`): its `axes`, as a run's note carries them. */
const uncalibratedNote = (path: string, axes: readonly string[]) => ({
  code: "uncalibrated",
  axes: [...axes],
  text: `${basename(path)}: no ${axes.join("/")} calibration found in the file; ${axes.every((a) => a === "z") ? "depths are in slices" : "lengths, areas and densities are in pixel units"}.`,
});

/** What the newest preview of this analysis ran with, in the record's keys. */
function previewFacts(a: Analysis, result: PreviewResult | null): Record<string, unknown> {
  if (!result || result.kind !== a.id) return {};
  const out = result.out;
  if (isProfile(out)) return { auc_windows_um: out.windows.map((w) => w.label), fit_r2_threshold: out.r2_threshold };
  const large = asFinite(out.summary.large_diameter_um);
  return { ...(out.scale !== 1 && { downsample_xy: out.scale }), ...(large !== null && { large_diameter_um: large }) };
}

/** The channel the newest preview measured, by name, for Methods to say when the settings leave the choice to the analysis
    (a run's per-sample `channel_used`, which its Record reads the same way); none before the first preview. */
export function previewChannels(a: Analysis, result: PreviewResult | null): string[] {
  if (!result || result.kind !== a.id) return [];
  const used = channelUsed(isProfile(result.out) ? result.out.channel_used : result.out.summary.channel_used);
  return used ? [used] : [];
}

/** The Live/Dead channels the newest preview took by position (its warnings say which), as a run records them (`channel_flags`),
    and those only a laser line or colour named ("488 nm": the preview's `imaged_as_only`), as a run records them (`channel_guesses`). */
function previewFlags(a: Analysis, result: PreviewResult | null): Record<string, unknown> {
  if (!result || result.kind !== a.id) return {};
  const guessed = isProfile(result.out) ? null : result.out.summary.imaged_as_only;
  const guesses = guessed && typeof guessed === "object" && Object.keys(guessed).length ? { channel_guesses: [{ stack: "", role: ROLE.primary, guessed }] } : {};
  const taken = (result.out.warnings ?? []).flatMap((w) => byPositionOf(w) ?? []);
  if (!taken.length) return guesses;
  const note = `no channel name shows a ${taken.map((t) => t.role).join(" or ")} dye; taken by position`;
  return { ...guesses, channel_flags: [{ stack: "", role: ROLE.primary, note, taken: Object.fromEntries(taken.map((t) => [t.role, t.index])) }] };
}

/** The run record these settings would make: a manifest's keys under `resolved`, a folder run's flat. */
export function analyzeRecord(a: Analysis, values: SettingValues, ctx: MethodsContext): Record<string, unknown> {
  // A run records its command's own switches: an inverted form switch ("Measure network branches") is the opposite flag.
  // only what the preview ran with: a run-only measure (texture, object spacing) is not described as done
  const ran = Object.entries(values).filter(([k]) => !a.previewable || a.params.every((p) => p.name !== k || previewTakes(a, p)));
  const flags = Object.fromEntries(ran.map(([k, v]) => [k, typeof v === "boolean" && a.params.some((p) => p.name === k && p.invert) ? !v : v]));
  const settings = { ...(a.input === "manifest" ? manifestPart(a, flags) : flags), ...previewFacts(a, ctx.result) };
  const common = {
    tool: a.id,
    channel_names: ctx.channelNames,
    files_read: { backgrounds: ctx.blanks && ctx.blanks.length > 1 ? [...ctx.blanks] : ctx.blank ? [ctx.blank] : [], ...(ctx.uncalibrated ? { stacks: [ctx.uncalibrated] } : {}) },
    // the loader's note on such a stack (`io._record_calibration`), so Methods says its lengths are in pixels
    ...(ctx.uncalibrated ? { notes: [uncalibratedNote(ctx.uncalibrated, ctx.missingAxes ?? ["y", "x"])] } : {}),
    _environment: { packages: ctx.version ? { fluorostats: ctx.version } : {} },
    ...previewFlags(a, ctx.result),
    ...(ctx.slices ? { n_slices: { min: ctx.slices, max: ctx.slices } } : {}),
  };
  return a.input === "manifest" ? { ...common, resolved: settings } : { ...common, ...settings };
}
