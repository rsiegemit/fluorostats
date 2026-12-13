import type { AnchorHTMLAttributes } from "react";
import { downloadUrl } from "../download";
import { host } from "./index";

type SaveLinkProps = Omit<AnchorHTMLAttributes<HTMLAnchorElement>, "href" | "download"> & {
  /** Where the engine serves the file. */
  href: string;
  /** The name it is saved under. */
  filename: string;
};

/** A link that saves a file the engine serves: the system's Save dialog in the desktop app, a download in a browser.
    In the app it is a button to assistive technology, as a native app's (r13 desktop L1), unless given a role. */
export function SaveLink({ href, filename, onClick, ...rest }: SaveLinkProps) {
  return (
    <a
      role={host.desktop ? "button" : undefined}
      {...rest}
      href={href}
      download={filename}
      onClick={(e) => {
        onClick?.(e);
        if (e.defaultPrevented) return;
        e.preventDefault();
        // an empty name (a run's .zip, named by the engine) still names what failed
        downloadUrl(href, filename).catch((err: unknown) => void host.notify(`${filename || "The file"} could not be saved: ${err instanceof Error ? err.message : String(err)}`, "error"));
      }}
    />
  );
}
