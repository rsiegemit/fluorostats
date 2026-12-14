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

/** Every section's patterns of a role (dyes, filter sets, words, laser lines, colours): what the engine takes a channel by
    (`viability.LIVE_DYES` / `DEAD_DYES`). */
const anyFor = (role: Role) => new RegExp(Object.values(dyeTable[role] as Record<string, unknown>).flatMap((p) => (Array.isArray(p) ? (p as string[]) : [])).join("|"), "i");
export const ROLE_NAME = { live: anyFor("live"), dead: anyFor("dead") };

/** Channels never taken as live or dead, by name or by position (`viability.NOT_LIVE_DEAD`): nuclear stains, transmitted
    light, fixed-cell stains and apoptosis markers. */
export const NOT_LIVE_DEAD = new RegExp([...dyeTable.nuclear_or_transmitted, ...dyeTable.not_live_dead].join("|"), "i");

/** How a microscope names a channel by its laser line or colour, not its dye (`viability._IMAGED_AS`); global, to blank them out. */
export const IMAGED_AS = new RegExp([...dyeTable.live.imaged_as, ...dyeTable.dead.imaged_as].join("|"), "gi");

/** Whether a channel name says `role` by any section the engine reads, so the engine would not take that role by position. */
export const namesRole = (role: Role, name: string): boolean => ROLE_NAME[role].test(name);

/** True when one channel is named for a live dye and another for a dead dye (Alexa Fluor 488 and PI); a channel the run
    never takes as live or dead ("Annexin V-FITC") names neither. */
export function namesLiveDead(names: readonly string[]): boolean {
  const named = (dyes: RegExp) => names.findIndex((n) => dyes.test(n) && !NOT_LIVE_DEAD.test(n));
  const live = named(LIVE_DYES);
  const dead = named(DEAD_DYES);
  return live >= 0 && dead >= 0 && live !== dead;
}
