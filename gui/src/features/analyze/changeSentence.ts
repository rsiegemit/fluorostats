// The one sentence that says what the last settings change did to the readout:
// "With smallest structure at 20 µm instead of 10 µm, structures found fell by 12
// and share of material volume fell from 41.2 % to 38.4 %." Pure functions.

import type { Param } from "@/api/types";
import { basename, fmtNumber, isFiniteNumber } from "@/lib/format";
import { windowLabelOf, windowTitle } from "@/lib/windows";
import type { StatRow } from "./labels";
import type { PreviewRequest } from "./requests";

/** A preview as it was shown: what was asked and the readout it gave. */
export interface Snapshot {
  request: PreviewRequest;
  rows: StatRow[];
  /** How many results the preview listed in all (the readout's and those below it), when known. */
  results?: number;
}

const NNBSP = "\u202f";
const MINUS = "−";

/** A request body one level flat: nested settings (`params.enrich`) become `enrich`. */
function flat(body: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(body).flatMap(([k, v]) => (v && typeof v === "object" && !Array.isArray(v) ? Object.entries(v as Record<string, unknown>) : [[k, v]])),
  );
}

const lower = (s: string) => (/^[A-Z][a-z]/.test(s) ? s[0]!.toLowerCase() + s.slice(1) : s);
const withUnit = (value: string, unit?: string | null) => (unit ? `${value}${NNBSP}${unit}` : value);

/** A setting's value in words, as its row shows it. */
export function settingText(param: Param | undefined, value: unknown): string {
  if (value === undefined || value === null || value === "") return "none";
  if (typeof value === "boolean") return value ? "on" : "off";
  if (isFiniteNumber(value)) return withUnit(fmtNumber(value), param?.unit);
  // a list of depth ranges ([[0, 100], "full"]) as ranges: "0–100 µm, full depth"
  if (Array.isArray(value) && value.some(Array.isArray)) return value.map((w) => windowTitle(windowLabelOf(w) ?? String(w))).join(", ");
  if (Array.isArray(value)) return value.map((v) => settingText(param, v)).join(", ");
  const text = String(value);
  const label = param?.choice_labels?.[text];
  return label ? lower(label) : text.includes("/") ? basename(text) : text;
}

/** The settings that differ between two requests, by name, with their old and new values. */
export function changedSettings(prev: PreviewRequest, next: PreviewRequest): { name: string; before: unknown; after: unknown }[] {
  const a = flat(prev.body);
  const b = flat(next.body);
  const names = [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((k) => k !== "path");
  return names.filter((k) => JSON.stringify(a[k]) !== JSON.stringify(b[k])).map((name) => ({ name, before: a[name], after: b[name] }));
}

/** The opening clause: which setting moved, from what to what. */
function settingClause(prev: PreviewRequest, next: PreviewRequest, params: Param[]): string | null {
  const changed = changedSettings(prev, next);
  if (!changed.length) return null;
  if (changed.length > 1) return `After changing ${changed.length} settings`;
  const { name, before, after } = changed[0]!;
  const param = params.find((p) => p.name === name);
  const label = name === "blank" ? "the blank" : lower(param?.label ?? name);
  // a switch is turned on or off (as the form shows it: an inverted switch the other way), named by its label in quotes as the
  // form shows it: a label is often a sentence ("The channel is a label image"), which no sentence of ours can carry bare
  if (typeof after === "boolean") return `Turning ${after !== !!param?.invert ? "on" : "off"} “${param?.label ?? name}”`;
  // a choice is named as the menu names it, in quotes: "set to “Detect automatically” instead of “First slice”"
  if (param?.kind === "choice" || param?.kind === "channel") {
    const shown = (v: unknown) => param.choice_labels?.[String(v ?? "")] ?? settingText(param, v);
    return `With ${label} set to “${shown(after)}” instead of “${shown(before)}”`;
  }
  // "brighter than surroundings by 3 ×" reads on; "smallest structure at 20 µm" needs the "at"
  const at = /\b(by|to|of|from|in)$/.test(label) ? "" : " at";
  return `With ${label}${at} ${settingText(param, after)} instead of ${settingText(param, before)}`;
}

const asNumber = (v: string) => Number(v.replace(/[,\s]/g, "").replace(MINUS, "-"));

/** How one readout number moved, with a verb of its own: "structures found fell by 12", "share of material volume fell from 41.2 % to 38.4 %". */
function rowClause(before: StatRow, after: StatRow): string {
  const label = lower(after.label);
  const a = asNumber(before.value);
  const b = asNumber(after.value);
  const range = `from ${withUnit(before.value, before.unit)} to ${withUnit(after.value, after.unit)}`;
  if (!Number.isFinite(a) || !Number.isFinite(b)) return `${label} changed ${range}`;
  const verb = b > a ? "rose" : "fell";
  // a count that moved by more than one is said by how much; a step of one, and a measure, from and to
  if (Number.isInteger(a) && Number.isInteger(b) && !after.unit && !/\./.test(after.value + before.value) && Math.abs(b - a) !== 1) return `${label} ${verb} by ${Math.abs(b - a)}`;
  return `${label} ${verb} ${range}`;
}

/** "a", "a and b", "a, b and c". */
const listOf = (items: string[]) => (items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`);

/** The rows that moved, each with its verb, as one list; past three, the rest are counted. */
function movedClause(moved: { before: StatRow; row: StatRow }[]): string {
  const said = moved.slice(0, 3).map((m) => rowClause(m.before, m.row));
  return listOf(moved.length > 3 ? [...said, `${moved.length - 3} more changed`] : said);
}

/** The results that came or went, as a sentence of its own: "3 results were added: objects 13 and mean area 2.5 µm²."
    `more` counts every result the preview lists, `added` those that joined the readout. Null when none did. */
function resultsSentence(added: StatRow[], more: number): string | null {
  const count = added.length && more < added.length ? added.length : Math.abs(more);
  if (!count) return null;
  const noun = count === 1 ? "1 result was" : `${count} results were`;
  if (!added.length) return `${noun} ${more > 0 ? "added" : "removed"}.`;
  const said = added.slice(0, 2).map((r) => `${lower(r.label)} ${withUnit(r.value, r.unit)}`);
  return `${noun} added: ${said.join(" and ")}${count > said.length ? " and more" : ""}.`;
}

/** What the last change did: the setting that moved and what the readout did, then, as a sentence of its own, the results
    that came or went; null for a different stack or when nothing changed. */
export function changeSentence(prev: Snapshot, next: Snapshot, params: Param[]): string | null {
  if (prev.request.kind !== next.request.kind || prev.request.body.path !== next.request.body.path) return null;
  const lead = settingClause(prev.request, next.request, params);
  const moved = next.rows
    .map((row) => ({ row, before: prev.rows.find((r) => r.key === row.key) }))
    .filter((m): m is { row: StatRow; before: StatRow } => !!m.before && m.before.value !== m.row.value);
  const added = next.rows.filter((row) => !prev.rows.some((r) => r.key === row.key));
  // results below the readout (a switch that measures more) count as well: never "did not change" when they came
  const results = resultsSentence(added, next.results !== undefined && prev.results !== undefined ? next.results - prev.results : 0);
  if (!lead && !moved.length) return results && `Since the last preview, ${results}`;
  if (!moved.length) return results ? `${lead}, ${results}` : `${lead}, the readout did not change.`;
  const effect = movedClause(moved);
  return `${lead ?? "Since the last preview"}, ${effect}.${results ? ` ${results}` : ""}`;
}
