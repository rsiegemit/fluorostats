// Files and folders that are gone, said once and the same way everywhere: by name, with the
// folders they were last seen in, never as a raw path (the full path is the tooltip's).

import { basename, dirname, fileStem } from "./format";

/** The folders a path was in, nearest two: "/Users/me/Gels/Treated/t1.tif" → "Gels › Treated". */
export const lastSeen = (path: string): string => {
  const folders = dirname(path).split(/[\\/]/).filter(Boolean);
  return folders.slice(-2).join(" › ");
};

/** A file or folder by the name the app shows: its stem for a file ("t1"), its name for a folder. */
export const shownName = (path: string): string => fileStem(basename(path));

/** "t1 is missing (last seen in Gels › Treated)": one missing file or folder in one line. */
export const missingText = (path: string): string => {
  const where = lastSeen(path);
  return `${shownName(path)} is missing${where ? ` (last seen in ${where})` : ""}`;
};

const ABSOLUTE = /(?:[A-Za-z]:)?[\\/](?:[^\\/\s:'"]+[\\/])+([^\\/\s:'"]+)/g;

/**
 * A server message with its paths said by their names: `known` (a path the caller holds,
 * which may contain spaces) exactly, then any other absolute path without spaces.
 */
export const withNames = (message: string, known: readonly string[] = []): string =>
  known
    .filter(Boolean)
    .sort((a, b) => b.length - a.length)
    .reduce((m, p) => m.split(p).join(basename(p)), message)
    .replace(ABSOLUTE, "$1");

/** A moved folder's chooser says, before Use, which folder the run will read: "Reads the stacks from “Copy B”." (r14 walk-3
    R13-12); the Repeat dialog, after Use, with how many: "Reads the 6 stacks from “Copy B”." (r15 Live/Dead R13-12) */
export const readsFrom = (folder: string, n?: number | null): string => `Reads the ${n ? `${n} ` : ""}stacks from “${basename(folder)}”.`;

/** Whether a server error says the file or folder is not there (HTTP 404). */
export const isMissing = (error: unknown): boolean => typeof error === "object" && error !== null && "status" in error && (error as { status: unknown }).status === 404;

/** A failure to read `path` in one plain sentence (no full stop): missing by name and place, or the reason with paths by name. */
export const failureText = (error: Error, path: string | null): string =>
  path && isMissing(error) && /does not exist$/.test(error.message.trim()) ? missingText(path) : withNames(error.message, path ? [path] : []);
