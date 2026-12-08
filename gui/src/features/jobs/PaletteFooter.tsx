import { ArrowDown, ArrowUp, CornerDownLeft } from "lucide-react";
import { Kbd } from "@/components";
import s from "./CommandPalette.module.css";

/** The key hints under the palette; decorative, since the list's own roles carry the meaning. */
export function PaletteFooter() {
  return (
    <div className={s.foot} aria-hidden="true">
      <span>
        <Kbd>
          <ArrowUp size={11} strokeWidth={2} />
        </Kbd>
        <Kbd>
          <ArrowDown size={11} strokeWidth={2} />
        </Kbd>
        to move
      </span>
      <span>
        <Kbd>
          <CornerDownLeft size={11} strokeWidth={2} />
        </Kbd>
        to open
      </span>
      <span>
        <Kbd>esc</Kbd>
        to close
      </span>
    </div>
  );
}
