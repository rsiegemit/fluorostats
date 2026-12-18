// Settings → what the server reads, built from the catalog: which settings a preview
// takes (`preview_fields`, its request model's fields), which a manifest takes
// (`manifest_fields`) and which manifest object each is nested under (`Param.group`).
// A field added on the server is sent without a change here. The interface names
// only the few settings whose request spells them differently.

import type { Analysis } from "@/api/types";
import { isObj } from "./record";
import { withoutReplaced } from "./unitPairs";

type Settings = Record<string, unknown>;

/** Settings a preview request names differently from the form (src/fluorostats/gui/preview.py). The
    catalog's no_skeleton switch is already inverted: on means measure. */
const PREVIEW_RENAMES: Readonly<Record<string, string>> = { auc_windows_um: "windows", no_skeleton: "measure_skeleton" };

/** A form value a request leaves out, so the driver's own default applies: "off" stands for the manifest's null. */
const ABSENT: Readonly<Record<string, unknown>> = { attenuation_correction: "off", depth_profile: false };

const isSet = (v: unknown) => (typeof v === "number" && Number.isFinite(v)) || typeof v === "boolean" || (typeof v === "string" && v !== "") || Array.isArray(v);

/** The settings with a value to send, as [form name, value]; one another replaces (a radius in pixels beside one in µm) is not sent. */
const sendable = (a: Analysis, all: Settings) => {
  const s = withoutReplaced(all);
  return a.params.filter((p) => isSet(s[p.name]) && s[p.name] !== ABSENT[p.name]).map((p) => ({ p, value: s[p.name] }));
};

/** The settings that `fields` takes, each at the top level or inside the object of its group. */
function build(a: Analysis, s: Settings, fields: readonly string[], rename: Readonly<Record<string, string>>): Settings {
  const groups = [...new Set(a.params.flatMap((p) => (p.group && fields.includes(p.group) ? [p.group] : [])))];
  const set = sendable(a, s);
  const top = set.filter(({ p }) => !(p.group && groups.includes(p.group)) && fields.includes(rename[p.name] ?? p.name));
  const nested = groups.map((g) => [g, Object.fromEntries(set.filter(({ p }) => p.group === g).map(({ p, value }) => [p.name, value]))]);
  return { ...Object.fromEntries(top.map(({ p, value }) => [rename[p.name] ?? p.name, value])), ...Object.fromEntries(nested) };
}

/** The preview request's settings besides the stack and its blank; unset ones are left to the server's defaults. */
export const previewBody = (a: Analysis, s: Settings): Settings => build(a, s, a.preview_fields ?? [], PREVIEW_RENAMES);

/** Whether a preview of `a` takes the setting `p` (at the top level or inside its group): one it does not take applies to the run only. */
export const previewTakes = (a: Analysis, p: Pick<Analysis["params"][number], "name" | "group">): boolean => {
  const fields = a.preview_fields ?? [];
  return fields.includes(PREVIEW_RENAMES[p.name] ?? p.name) || (!!p.group && fields.includes(p.group));
};

/** The settings a batch manifest carries (manifest analyses; a folder analysis has no manifest fields). */
export const manifestPart = (a: Analysis, s: Settings): Settings => build(a, s, a.manifest_fields, {});

/** The manifest keys `manifestPart` can write, which a loaded file's values never override. */
export const manifestKeys = (a: Analysis): string[] => [
  ...new Set(a.params.flatMap((p) => (p.group && a.manifest_fields.includes(p.group) ? [p.group] : a.manifest_fields.includes(p.name) ? [p.name] : []))),
];

/** A loaded manifest → the settings form's values (the inverse of `manifestPart`). */
export function loadSettings(a: Analysis, m: Settings): Settings {
  const read = (name: string, group: string | null | undefined): unknown => {
    if (group && a.manifest_fields.includes(group)) return isObj(m[group]) ? m[group][name] : undefined;
    return a.manifest_fields.includes(name) ? m[name] : undefined;
  };
  return Object.fromEntries(
    a.params.flatMap((p) => {
      const v = read(p.name, p.group);
      return v === undefined ? [] : [[p.name, v === null && p.name in ABSENT ? ABSENT[p.name] : v]];
    }),
  );
}
