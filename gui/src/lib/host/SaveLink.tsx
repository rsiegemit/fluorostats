import type { AnchorHTMLAttributes, ButtonHTMLAttributes, MouseEvent } from "react";
import { downloadUrl } from "../download";
import { host } from "./index";

type SaveLinkProps = Omit<AnchorHTMLAttributes<HTMLAnchorElement>, "href" | "download"> & {
  /** Where the engine serves the file. */
  href: string;
  /** The name it is saved under. */
  filename: string;
};

/** A control that saves a file the engine serves: the system's Save dialog in the desktop app, a download in a browser.
    In a browser it is a link (it has a download address to open in a new tab or copy). In the app it is a button, as a
    native app's is, never an anchor the window could drag as a link (r13 desktop L1; r1b L12). */
export function SaveLink({ href, filename, onClick, ...rest }: SaveLinkProps) {
  const save = (e: MouseEvent<HTMLElement>) => {
    onClick?.(e as MouseEvent<HTMLAnchorElement>);
    if (e.defaultPrevented) return;
    e.preventDefault();
    // an empty name (a run's .zip, named by the engine) still names what failed
    downloadUrl(href, filename).catch((err: unknown) => void host.notify(`${filename || "The file"} could not be saved: ${err instanceof Error ? err.message : String(err)}`, "error"));
  };
  if (host.desktop) return <button type="button" {...(rest as ButtonHTMLAttributes<HTMLButtonElement>)} onClick={save} />;
  return <a {...rest} href={href} download={filename} onClick={save} />;
}
