import { useEffect } from "react";
import clsx from "clsx";
import { create } from "zustand";
import { land } from "@/lib/focusRescue";
import s from "./SkipLink.module.css";

/** Where the skip link goes when the workspace names nowhere in particular: the workspace's own title. */
const GENERAL = "Skip to content";

interface Skip {
  label: string;
  go: () => void;
}

const useSkip = create<{ skip: Skip | null; set: (skip: Skip | null) => void }>((set) => ({ skip: null, set: (skip) => set({ skip }) }));

/** A workspace with one place a keyboard user is bound for names it ("Skip to Run"): the link that is the page's first Tab stop goes there. */
export function useSkipTo(label: string, go: () => void) {
  const set = useSkip((st) => st.set);
  useEffect(() => {
    set({ label, go });
    return () => set(null);
  }, [set, label, go]);
}

/** Focus the workspace's title, where reading starts. */
function focusWorkspace() {
  const main = document.querySelector<HTMLElement>("main");
  const title = [...(main?.querySelectorAll<HTMLElement>("h1, h2") ?? [])].find((e) => e.getClientRects().length > 0);
  const to = title ?? main;
  if (to) land(to);
}

/**
 * The page's first Tab stop: a link, hidden until it has focus, past the top bar to the workspace, or to the one control
 * the workspace names (`useSkipTo`). The top bar is seven stops; a screen-reader user has its landmarks, a keyboard user
 * has this.
 */
export function SkipLink() {
  const skip = useSkip((st) => st.skip);
  return (
    <a
      className={clsx("visually-hidden", s.skip)}
      href="#main"
      onClick={(e) => {
        e.preventDefault();
        (skip?.go ?? focusWorkspace)();
      }}
    >
      {skip?.label ?? GENERAL}
    </a>
  );
}
