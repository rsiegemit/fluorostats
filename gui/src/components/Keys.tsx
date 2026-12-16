import type { ReactNode } from "react";
import { capOf, isMac, type Key } from "@/lib/shortcuts";
import s from "./Keys.module.css";

/** A keyboard key cap. */
export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className={s.kbd}>{children}</kbd>;
}

/** Key caps for keys pressed together ("⌘ K" on a Mac, "Ctrl K" elsewhere). */
export function Keys({ keys }: { keys: Key[] }) {
  const mac = isMac();
  return (
    <span className={s.keys}>
      {keys.map((k, i) => (
        <Kbd key={`${k}-${i}`}>{capOf(k, mac)}</Kbd>
      ))}
    </span>
  );
}
