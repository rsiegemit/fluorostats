// The one rule for the command line's options in the interface's text: an option is reworded as where the
// interface sets it, never stripped (that leaves "()" and "with ,"), and a column name is said by its label.

import { upperFirst } from "./format";
import { metricInfo } from "./metrics";

/** Each option an engine message sends the reader to, as the interface says it. */
const WHERE: Record<string, string> = {
  "--pixel-size-um": "the pixel size for the run",
  "--z-step-um": "the z-step for the run",
  "--leave-out": "the Leave out button",
  "--conditions": "the conditions in Experiment",
  "--condition-from": "the condition rule in Experiment",
  "--planes": "the answer about the planes",
  "--time-points": "the time-points setting",
  "--min-size": "the minimum object size",
  "--min-size-um3": "the minimum object size (volume)",
  "--min-size-um2": "the minimum object size (area)",
  "--bg-radius-um": "the background correction radius",
  "--local-block-um": "the local threshold",
  "--split-min-distance-um": "the split distance",
  "--seed-sigma-um": "the blob size",
  "--channel-is-labels": "the switch “The channel is a label image”",
};

// Each setting's label by its bare name ("bg_radius_um" → "Background correction radius"), as the first analysis that has it labels it.
let labels = new Map<string, string>();

/** A setting a note names by its bare name (`notes` "settings"), as the form labels it; humanised when the catalog has not come. */
export const settingLabelOf = (name: string): string => labels.get(name) ?? upperFirst(name.replace(/_um\d?$/, "").replace(/_/g, " "));

// The settings an engine message names by their manifest key ("seg.live_is_labels", "seg.min_diameter_um"), each by the label
// the catalog gives its setting (`takeSettingLabels`): Live/Dead has one label switch per channel, and a hint says which one.
let settings = new Map<string, string>();

/** Take the words for each setting the catalog serves in a manifest group, by the key a note names it by ("<group>.<name>"). */
export function takeSettingLabels(analyses: readonly { params: readonly { name: string; label: string; kind: string; group?: string | null }[] }[]): void {
  settings = new Map(analyses.flatMap((a) => a.params.flatMap((p) => (p.group ? [[`${p.group}.${p.name}`, p.kind === "boolean" ? `the switch “${p.label}”` : `“${p.label}”`] as const] : []))));
  // the first analysis's label wins: Map keeps the last of a repeated key, so the list goes in reversed
  labels = new Map(analyses.flatMap((a) => a.params.map((p) => [p.name, p.label] as const)).reverse());
}

/** `text` with each setting it names by its manifest key said as its form does, a switch as "the switch “…”" and any
    other setting by its label ("set seg.min_diameter_um to a size in the sample or a smaller min_size": the pixel form of
    that setting, which the form has not, is "a smaller value"; r38 app-real plainMessage). */
export function inSettingWords(text: string): string {
  const named = [...settings].sort((a, b) => b[0].length - a[0].length).reduce((out, [key, said]) => out.split(key).join(said), text);
  return named.replace(/\ba smaller min_size\b/g, "a smaller value");
}

/** `text` with every option said as where the interface sets it, and each of `columns` (raw column names a note lists) by its label.
    Each phrase opens with its article ("the", "its"); after one of the text's own ("a smaller --min-size", "the --x") it is dropped,
    so the text reads "a smaller minimum object size", never "a smaller the minimum object size". */
export function inInterfaceWords(text: string, columns: readonly string[] = []): string {
  const said = text.replace(/((?:\b(?:an?|the|its|their|another)\b(?: [a-z]+)? )?)(--[a-z][a-z-]*)/gi, (_all, lead: string, flag: string) => {
    const where = WHERE[flag] ?? "its setting";
    return lead + (lead ? where.replace(/^(?:the|its) /, "") : where);
  });
  return columns.reduce((out, column) => out.split(column).join(metricInfo(column).label), inSettingWords(said));
}
