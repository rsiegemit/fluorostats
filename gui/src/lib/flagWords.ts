// The one rule for the command line's options in the interface's text: an option is reworded as where the
// interface sets it, never stripped (that leaves "()" and "with ,"), and a column name is said by its label.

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
  "--channel-is-labels": "the switch “The channel is a label image”",
};

/** `text` with every option said as where the interface sets it, and each of `columns` (raw column names a note lists) by its label.
    Each phrase opens with its article ("the", "its"); after one of the text's own ("a smaller --min-size", "the --x") it is dropped,
    so the text reads "a smaller minimum object size", never "a smaller the minimum object size". */
export function inInterfaceWords(text: string, columns: readonly string[] = []): string {
  const said = text.replace(/((?:\b(?:an?|the|its|their|another)\b(?: [a-z]+)? )?)(--[a-z][a-z-]*)/gi, (_all, lead: string, flag: string) => {
    const where = WHERE[flag] ?? "its setting";
    return lead + (lead ? where.replace(/^(?:the|its) /, "") : where);
  });
  return columns.reduce((out, column) => out.split(column).join(metricInfo(column).label), said);
}
