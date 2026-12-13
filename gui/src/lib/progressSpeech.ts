// What a screen reader is told as a run goes: the same count the screen shows, spoken at most
// every few seconds so a fast run does not talk over itself, and never left behind it.

/** The least time between two spoken counts (s). */
export const SPEAK_EVERY_S = 5;

/** The count last spoken, and when. */
export interface Spoken {
  done: number;
  at: number;
}

/** Whether the count `done` at `now` (s) should be spoken, after `last`: it changed and the quiet time has passed. */
export const speakNow = (last: Spoken, done: number, now: number): boolean => done !== last.done && now - last.at >= SPEAK_EVERY_S;

/** The count as the screen shows it and a screen reader hears it, in the run's word for a sample (`sampleNoun`):
    "8 of 29 stacks measured", "8 images measured". */
export const countSentence = (done: number, total: number | null, noun = "stack"): string =>
  `${done}${total !== null ? ` of ${total}` : ""} ${noun}${total === 1 || (total === null && done === 1) ? "" : "s"} measured`;
