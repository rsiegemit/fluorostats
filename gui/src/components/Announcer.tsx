import { create } from "zustand";

interface Announcement {
  text: string;
  /** Bumped on every call, so the same words said twice are heard twice. */
  seq: number;
}

const useAnnouncement = create<Announcement>(() => ({ text: "", seq: 0 }));

/** Say `text` to screen readers, politely (after what they are reading): a run's progress, a run finished. */
export const announce = (text: string) => useAnnouncement.setState((a) => ({ text, seq: a.seq + 1 }));

/** The app's one polite live region; mounted once, in the shell, so it outlives every screen. */
export function Announcer() {
  const { text, seq } = useAnnouncement();
  return (
    <div className="visually-hidden" role="status" aria-live="polite" aria-atomic="true">
      <span key={seq}>{text}</span>
    </div>
  );
}
