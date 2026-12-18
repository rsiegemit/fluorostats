import { useState } from "react";
import clsx from "clsx";
import { api } from "@/api/client";
import s from "./FiguresTab.module.css";

/** The longest side, in pixels, of the small print the list asks for: twice its box's, so it stays sharp on a dense screen. */
const PRINT_PX = 64;

/**
 * A figure's small print in the list: a neutral block until it has loaded (never a black or empty square), the figure's own
 * print after; one that cannot be loaded stays the block. `bare`: an image drawn on its own dark field, with no paper round it.
 */
export function FigureThumb({ path, bare }: { path: string; bare: boolean }) {
  const [loaded, setLoaded] = useState(false);
  return (
    <span className={clsx(s.rowThumb, !loaded && s.thumbWaiting)} aria-hidden="true" data-loaded={loaded || undefined}>
      <img className={clsx(bare && s.bare)} src={api.rawSmallUrl(path, PRINT_PX)} alt="" loading="lazy" decoding="async" onLoad={() => setLoaded(true)} />
    </span>
  );
}
