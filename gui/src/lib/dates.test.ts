import { dayKey, fmtClock, fmtDate, sameDay } from "./dates";

describe("dates", () => {
  it("write a day and a time one way, and tell days apart in the computer's zone", () => {
    const d = new Date(2026, 6, 28, 23, 30);
    expect(fmtDate(d)).toBe("28 Jul 2026");
    expect(fmtClock(d)).toBe("23:30");
    expect(sameDay(d, new Date(2026, 6, 28, 0, 5))).toBe(true);
    expect(sameDay(d, new Date(2026, 6, 29, 0, 5))).toBe(false);
    expect(dayKey(d)).toBe(dayKey(new Date(2026, 6, 28, 1)));
  });
});
