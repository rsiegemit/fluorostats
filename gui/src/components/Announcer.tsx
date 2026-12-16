import { useEffect } from "react";
import { create } from "zustand";

interface Announcement {
  text: string;
  /** Bumped on every call, so the same words said twice are heard twice. */
  seq: number;
  /** When it was said (ms), so a route change it caused (a run finishing opens Results) does not cut it off. */
  at: number;
}

const useAnnouncement = create<Announcement>(() => ({ text: "", seq: 0, at: 0 }));

/** How long a message stays in the live region: long enough to be read, short enough that a screen reader
    moving through the page later never finds an old "Run finished" on another screen. */
export const ANNOUNCE_HOLD_MS = 5000;

/** Say `text` to screen readers, politely (after what they are reading): a run's progress, a run finished. */
export const announce = (text: string) => useAnnouncement.setState((a) => ({ text, seq: a.seq + 1, at: Date.now() }));

/** A message said this recently survives the route change it led to. */
const FRESH_MS = 1000;

const quiet = () => useAnnouncement.setState((a) => (a.text ? { ...a, text: "" } : a));
const quietIfStale = () => useAnnouncement.setState((a) => (a.text && Date.now() - a.at > FRESH_MS ? { ...a, text: "" } : a));

/** The app's one polite live region; mounted once, in the shell, so it outlives every screen. It empties a few
    seconds after each message and whenever `location` (the route) changes. */
export function Announcer({ location }: { location?: string }) {
  const { text, seq } = useAnnouncement();
  useEffect(() => {
    if (!text) return;
    const t = window.setTimeout(quiet, ANNOUNCE_HOLD_MS);
    return () => window.clearTimeout(t);
  }, [text, seq]);
  useEffect(() => quietIfStale, [location]);
  return (
    <div className="visually-hidden" role="status" aria-live="polite" aria-atomic="true">
      <span key={seq}>{text}</span>
    </div>
  );
}
