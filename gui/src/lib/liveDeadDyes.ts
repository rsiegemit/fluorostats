// Whether a stack's channel names say Live/Dead: a live dye and a dead dye both named.
// The same names `viability.LIVE_DYES` / `DEAD_DYES` (src/fluorostats/viability.py) read; keep the two in step.

const LIVE_DYES = /calcein|fitc|gfp|alexa.*488|af\s*488/i;
const DEAD_DYES = /propidium|\bpi\b|ethd|ethidium/i;

/** True when one channel is named for a live dye and another for a dead dye (Alexa Fluor 488 and PI). */
export function namesLiveDead(names: readonly string[]): boolean {
  const live = names.findIndex((n) => LIVE_DYES.test(n));
  const dead = names.findIndex((n) => DEAD_DYES.test(n));
  return live >= 0 && dead >= 0 && live !== dead;
}
