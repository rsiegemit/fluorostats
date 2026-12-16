// Dates and clock times, written one way everywhere and in one explicit time zone (the
// computer's), so every browser engine reads a file's day alike: WebKit's toLocaleDateString
// and Chromium's could put the same instant on different days.

import { MISSING } from "./format";

/** The computer's time zone, named once. */
const ZONE = Intl.DateTimeFormat().resolvedOptions().timeZone;

/** A formatter in that zone; a date that is no date (a missing time) reads "—" rather than throwing. */
const formatter = (o: Intl.DateTimeFormatOptions) => {
  const f = new Intl.DateTimeFormat("en-GB", { ...o, timeZone: ZONE });
  return { format: (d: Date) => (Number.isNaN(d.getTime()) ? MISSING : f.format(d)) };
};

const DAY_KEY = formatter({ year: "numeric", month: "2-digit", day: "2-digit" });
const DATE = formatter({ day: "numeric", month: "short", year: "numeric" });
const CLOCK = formatter({ hour: "2-digit", minute: "2-digit" });
const WEEKDAY = formatter({ weekday: "short" });

/** The calendar day of `d`, for comparing days: "11/12/2026". */
export const dayKey = (d: Date) => DAY_KEY.format(d);
/** Whether two instants fall on one calendar day in the computer's zone. */
export const sameDay = (a: Date, b: Date) => !Number.isNaN(a.getTime()) && dayKey(a) === dayKey(b);
/** "19 Nov 2026". */
export const fmtDate = (d: Date) => DATE.format(d);
/** "14:02". */
export const fmtClock = (d: Date) => CLOCK.format(d);
/** "Mon". */
export const fmtWeekday = (d: Date) => WEEKDAY.format(d);
