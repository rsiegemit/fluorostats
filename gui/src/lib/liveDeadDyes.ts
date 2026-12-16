// Whether a stack's channel names say Live/Dead: a live dye and a dead dye both named.
// The vocabulary is the package's dyes.json, as the server serves it (`vocabulary.ts`), which viability.py reads too.
// Only the sections its `chooses_analysis` names choose the analysis (dye names): a laser line, a colour or a reporter
// (488 nm, Green/Red, GFP, mCherry) says how a channel was imaged or which cells carry a reporter, not that the
// experiment is Live/Dead, so it never does.

import { fromVocabulary, type Dyes } from "./vocabulary";

type Role = "live" | "dead";

const join = (patterns: readonly string[], flags = "i") => new RegExp(patterns.join("|"), flags);

/** One role's patterns from the given sections, or from all of them. */
function sectionsOf(dyes: Dyes, role: Role, only?: readonly string[]): string[] {
  const sections = dyes[role] as Record<string, unknown>;
  return Object.entries(sections).flatMap(([s, p]) => (Array.isArray(p) && (!only || only.includes(s)) ? (p as string[]) : []));
}

const rules = fromVocabulary(({ dyes }) => ({
  // the sections that choose the analysis
  chooses: { live: join(sectionsOf(dyes, "live", dyes.chooses_analysis.sections)), dead: join(sectionsOf(dyes, "dead", dyes.chooses_analysis.sections)) },
  // every section: what the engine takes a channel by (`viability.LIVE_DYES` / `DEAD_DYES`)
  name: { live: join(sectionsOf(dyes, "live")), dead: join(sectionsOf(dyes, "dead")) },
  // never live or dead, by name or by position (`viability.NOT_LIVE_DEAD`)
  never: join([...dyes.nuclear_or_transmitted, ...dyes.not_live_dead]),
  // of those, the nuclear stains and transmitted light: the rest are fixed-cell stains and apoptosis markers
  nuclear: join(dyes.nuclear_or_transmitted),
  // a laser line or colour, not a dye (`viability._IMAGED_AS`); global, to blank them out
  imagedAs: join([...dyes.live.imaged_as, ...dyes.dead.imaged_as], "gi"),
}));

/** Every section's patterns of each role: what the engine takes a channel by. */
export const roleName = (role: Role): RegExp => rules().name[role];

/** Channels never taken as live or dead, by name or by position: nuclear stains, transmitted light, fixed-cell stains
    and apoptosis markers. */
export const notLiveDead = (): RegExp => rules().never;

/** What a channel that is never live or dead is, as the engine says it (`viability_channels.NUCLEAR_LEFT`, `DEATH_LEFT`). */
export const notLiveDeadKind = (name: string): string => (rules().nuclear.test(name) ? "a nuclear stain or transmitted light" : "an apoptosis marker or a fixed-cell stain");

/** How a microscope names a channel by its laser line or colour, not its dye; global, to blank them out. */
export const imagedAs = (): RegExp => rules().imagedAs;

/** Whether a channel name says `role` by any section the engine reads, so the engine would not take that role by position. */
export const namesRole = (role: Role, name: string): boolean => roleName(role).test(name);

/** True when one channel is named for a live dye and another for a dead dye (Alexa Fluor 488 and PI); a channel the run
    never takes as live or dead ("Annexin V-FITC") names neither. */
export function namesLiveDead(names: readonly string[]): boolean {
  const { chooses, never } = rules();
  const named = (dyes: RegExp) => names.findIndex((n) => dyes.test(n) && !never.test(n));
  const live = named(chooses.live);
  const dead = named(chooses.dead);
  return live >= 0 && dead >= 0 && live !== dead;
}
