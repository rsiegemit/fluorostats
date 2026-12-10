// Whether a stack's channel names say Live/Dead: a live dye and a dead dye both named.
// The dye names of `viability.LIVE_DYES` / `DEAD_DYES` (src/fluorostats/viability.py); keep the two in step.
// Only names of viability dyes choose the analysis: a laser line, a colour or a reporter (488 nm, Green/Red,
// GFP, mCherry) says how a channel was imaged or which cells carry a reporter, not that the experiment is
// Live/Dead, so it never does.

const LIVE_DYES = /calcein|fitc|fluorescein|alexa.*488|af\s*488|cf\s*488/i;
const DEAD_DYES = /propidium|\bpi\b|ethd|ethidium|sytox|7-?aad|draq\s*7|to-?pro/i;

/** True when one channel is named for a live dye and another for a dead dye (Alexa Fluor 488 and PI). */
export function namesLiveDead(names: readonly string[]): boolean {
  const live = names.findIndex((n) => LIVE_DYES.test(n));
  const dead = names.findIndex((n) => DEAD_DYES.test(n));
  return live >= 0 && dead >= 0 && live !== dead;
}
