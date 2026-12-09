import { RotateCw, Unplug } from "lucide-react";
import { Button } from "@/components";
import { host } from "@/lib/host";
import s from "./SignedOut.module.css";

/** Shown when the server refuses this window. In a browser: it was opened without the
    launch link, or FluoroStats was restarted since (every launch has a new link). In the
    desktop app: its engine stopped, and restarting it reconnects the window. */
export function SignedOut() {
  if (host.desktop) {
    return (
      <main className={s.page}>
        <div className={s.box}>
          <Unplug size={22} strokeWidth={1.75} className={s.icon} aria-hidden="true" />
          <h1 className={s.title}>FluoroStats’ engine stopped</h1>
          <p className={s.body}>Your runs and results are kept. Restart the engine to carry on where you were.</p>
          <Button icon={<RotateCw size={14} strokeWidth={1.75} />} onClick={() => host.reconnect()}>
            Restart engine
          </Button>
        </div>
      </main>
    );
  }
  return (
    <main className={s.page}>
      <div className={s.box}>
        <Unplug size={22} strokeWidth={1.75} className={s.icon} aria-hidden="true" />
        <h1 className={s.title}>This window is not connected to FluoroStats</h1>
        <p className={s.body}>
          Each time FluoroStats starts it prints a new link. Open the link shown in the window where you ran{" "}
          <code>fluorostats gui</code>, or start it again: it opens the interface for you.
        </p>
        <Button icon={<RotateCw size={14} strokeWidth={1.75} />} onClick={() => host.reconnect()}>
          Try again
        </Button>
      </div>
    </main>
  );
}
