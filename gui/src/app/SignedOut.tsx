import { RotateCw, Unplug } from "lucide-react";
import { Button } from "@/components";
import s from "./SignedOut.module.css";

/** Shown when the server refuses this window: it was opened without the launch link,
    or FluoroStats was restarted since (every launch has a new link). */
export function SignedOut() {
  return (
    <main className={s.page}>
      <div className={s.box}>
        <Unplug size={22} strokeWidth={1.75} className={s.icon} aria-hidden="true" />
        <h1 className={s.title}>This window is not connected to FluoroStats</h1>
        <p className={s.body}>
          Each time FluoroStats starts it prints a new link. Open the link shown in the window where you ran{" "}
          <code>fluorostats gui</code>, or start it again: it opens the interface for you.
        </p>
        <Button icon={<RotateCw size={14} strokeWidth={1.75} />} onClick={() => window.location.reload()}>
          Try again
        </Button>
      </div>
    </main>
  );
}
