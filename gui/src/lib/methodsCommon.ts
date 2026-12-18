// Words the Methods sentences of every analysis share: the software, a channel, a choice, the files left unmeasured.

import type { Analysis } from "@/api/types";
import { asFinite, countWord, fileNames, listed, withoutAside } from "./format";
import type { Obj, RecordView, SkippedFile } from "./record";
import type { Tested } from "./methodsTests";
import { isPlaceholderChannel } from "./channelName";

/** The sentences of one analysis; `analysis` is its catalog entry, when loaded. */
export type SentenceFn = (r: RecordView, m: Obj, analysis: Analysis | undefined, tested?: Tested | null) => string[];

/** The software the run used: its version, Python, and the GPU when it computed on one (`RecordView.gpu`; a CPU run says nothing of its device). */
export const versionPhrase = (r: RecordView) => {
  const setup = [r.python ? `Python ${r.python}` : "", r.gpu ? `computed on a GPU: ${r.gpu}` : ""].filter(Boolean).join("; ");
  return `fluorostats${r.version ? ` ${r.version}` : ""}${setup ? ` (${setup})` : ""}`;
};

const ORDINALS = ["first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth", "ninth", "tenth"];

/** A channel by its place when it has no name: "first channel" for index 0 (the files count from 0, people from 1). */
const channelOrdinal = (ch: number) => (ORDINALS[ch] ? `${ORDINALS[ch]} channel` : `channel ${ch + 1}`);

/** " (FITC)" by the channel's recorded name; " (first channel)" when no name, or only a placeholder, was recorded; " (FITC, chosen automatically)" by the names a run that chose it itself measured (`chosen`); "" else. */
export function channelPhrase(ch: number | null, name: string | null | undefined, chosen: readonly string[] = []): string {
  if (ch === null) return chosen.length ? ` (${listed([...chosen])}, chosen automatically)` : "";
  return name && !isPlaceholderChannel(name) ? ` (${name})` : ` (${channelOrdinal(ch)})`;
}

export const channelOf = (r: RecordView, m: Obj) => {
  const ch = asFinite(m.channel);
  return { ch, name: ch === null ? null : r.channelNames[ch] };
};

/** A choice in words, as the settings form names it, without its explanation: "Otsu (most images)" → "Otsu". */
export function choiceWord(analysis: Analysis | undefined, name: string, value: string): string {
  const label = analysis?.params.find((p) => p.name === name)?.choice_labels?.[value];
  return label ? withoutAside(label) : value;
}

/** Files a run found and could not measure, by name (up to three), or "". */
export function skippedSentence(skipped: readonly SkippedFile[]): string {
  const names = skipped.map((s) => s.file);
  const n = names.length;
  if (n === 0) return "";
  return `${countWord(n)} further ${n === 1 ? "file" : "files"}${fileNames(names)} could not be measured and ${n === 1 ? "was" : "were"} left out of the results.`;
}
