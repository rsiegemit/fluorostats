// Whether a stack's channel names say Live/Dead: a live dye and a dead dye both named.
// The vocabulary is src/fluorostats/dyes.json, which viability.py reads too. Only the sections its
// `chooses_analysis` names choose the analysis (dye names): a laser line, a colour or a reporter (488 nm,
// Green/Red, GFP, mCherry) says how a channel was imaged or which cells carry a reporter, not that the
// experiment is Live/Dead, so it never does.

import dyeTable from "../../../src/fluorostats/dyes.json";

type Role = "live" | "dead";

/** One role's patterns from the sections that choose the analysis. */
function choosing(role: Role): RegExp {
  const sections = dyeTable[role] as Record<string, unknown>;
  const patterns = dyeTable.chooses_analysis.sections.flatMap((s) => (Array.isArray(sections[s]) ? (sections[s] as string[]) : []));
  return new RegExp(patterns.join("|"), "i");
}

const LIVE_DYES = choosing("live");
const DEAD_DYES = choosing("dead");

/** True when one channel is named for a live dye and another for a dead dye (Alexa Fluor 488 and PI). */
export function namesLiveDead(names: readonly string[]): boolean {
  const live = names.findIndex((n) => LIVE_DYES.test(n));
  const dead = names.findIndex((n) => DEAD_DYES.test(n));
  return live >= 0 && dead >= 0 && live !== dead;
}
