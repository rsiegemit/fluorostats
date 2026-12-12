// The folders of data the app knows of (the open dataset, the folder the library shows, the data every listed run
// read), kept for the desktop app's Save dialog: a figure or a .zip saved into one of them is asked about first, and
// such a folder is never remembered as the next save's start (desktop/src-tauri/src/save.rs).

let known: readonly string[] = [];

/** Keep `folders` (any order, repeats and empty ones dropped) as the data folders the next save checks against. */
export function setDataFolders(folders: readonly (string | null | undefined)[]): void {
  known = [...new Set(folders.filter((f): f is string => !!f && f.trim() !== ""))];
}

/** The data folders known now. */
export const dataFolders = (): readonly string[] => known;

/** The header save_file reads them from (save.rs DATA_HEADER): percent-encoded paths joined by commas (a header value may hold no newline, and encodeURIComponent encodes every comma). */
export const DATA_HEADER = "x-data-folders";

/** Them as that header's value. */
export const dataFoldersHeader = (folders: readonly string[] = known): string => folders.map(encodeURIComponent).join(",");
