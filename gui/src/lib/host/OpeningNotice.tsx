import { Hourglass } from "lucide-react";
import { ICON_LG } from "@/components/icon";
import { useApp } from "@/app/store";
import { basename } from "../format";
import { useAfter } from "../useAfter";
import { host } from "./index";
import { SLOW_LISTING_MS, waitingFor } from "./openPaths";
import s from "./SavedNotice.module.css";

/** Where macOS keeps the permission a folder under Desktop, Documents or Downloads waits on. */
const WHERE = "System Settings › Privacy & Security › Files and Folders";

/** Home would show with only a bare title while the system holds the request to read a folder the user opened (a Mac asks
    once per folder, and nothing else shows it): after a few seconds, say what it waits for and where that is set (r37 desktop-window N1). */
export function OpeningNotice() {
  const opening = useApp((st) => st.opening);
  const late = useAfter(opening !== null, SLOW_LISTING_MS);
  const name = opening ? `“${basename(opening)}”` : "";
  return (
    <div className={s.region} role="status" aria-live="polite">
      {late && (
        <div className={s.notice}>
          <Hourglass {...ICON_LG} className={s.icon} aria-hidden="true" />
          <p className={s.line} title={opening ?? undefined}>
            {waitingFor(host.platform, name)}
            {host.platform === "mac" && ` If it asked, allow it, or turn it on under ${WHERE}.`}
          </p>
        </div>
      )}
    </div>
  );
}
