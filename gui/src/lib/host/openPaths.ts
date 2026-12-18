// Opening paths the system handed over (the Open dialog, files dropped on the window,
// Open With and the Dock icon): a stack opens in Explore, a run's folder in Results, a
// dataset folder at its first stack in Explore (the library on that folder, the workspace cleared, when it holds none). What
// each path is comes from the engine's own listing.

import { useCallback } from "react";
import { useNavigate } from "react-router-dom";
import { api, ApiError } from "@/api/client";
import { useQueryClient } from "@tanstack/react-query";
import { keys, useFormats, useRoots } from "@/api/hooks";
import type { Entry, FileFormat, Listing, Roots, StackHeader } from "@/api/types";
import { useApp } from "@/app/store";
import { safeLocalStorage } from "../storage";
import { basename, dirname, fileStem, listed } from "../format";
import { host } from "./index";
import type { Platform } from "./types";
import { APP_NAME } from "@/lib/appName";
import { datasetChannels } from "@/lib/defaultAnalysis";
import { looksLikeBlank, naturalCompare } from "@/lib/names";
import { rootOf } from "@/lib/format";
import { useAfter } from "@/lib/useAfter";
import { readRecent, RECENT_DATASETS_KEY, withRecent, writeRecent } from "@/lib/recent";
import { folderStacks } from "@/lib/stacks";

type OpenTarget =
  | { kind: "stack" | "folder" | "run"; path: string }
  /** outside the readable folders; refused by the system (macOS privacy settings); its folder could not be
      listed; never answered (`unanswered`); or listed, but neither a stack, a folder nor a run */
  | { kind: "outside" | "denied" | "unreadable" | "unanswered" | "unsupported"; path: string };

/** The engine did not answer a request to make chosen paths readable (it was restarting, say); its message says so. */
export class GrantUnanswered extends Error {}

/** How long to wait before asking the engine a second time: the first request after it restarts can fail before the
    window has settled on it (r13 desktop N2). */
const GRANT_RETRY_MS = 1000;

/** Whether the engine answered and refused the paths (a whole disk, a path no longer there), rather than not answering. */
const refusedGrant = (e: unknown) => e instanceof ApiError && e.status >= 400 && e.status < 500 && e.status !== 401;

/**
 * The folders that may be read once `paths`, chosen by the user in the system's dialog or dropped on
 * the window, are opened: in the desktop app the engine makes each one's folder readable (an external
 * drive, say) and remembers it; a browser keeps `roots`. A path the engine refuses stays outside. An engine that does
 * not answer is asked once more, then `GrantUnanswered` is thrown: what the user chose is never called outside.
 */
export async function rootsFor(paths: string[], desktop: boolean, roots: string[], grant: (paths: string[]) => Promise<Roots>, retryMs = GRANT_RETRY_MS): Promise<string[]> {
  if (!desktop) return roots;
  for (let attempt = 0; ; attempt++) {
    try {
      return (await grant(paths)).roots;
    } catch (e) {
      if (refusedGrant(e)) return roots;
      if (attempt > 0) throw new GrantUnanswered(`${APP_NAME} could not open “${basename(paths[0] ?? "")}”: its engine did not answer. Open it again.`);
    }
    await new Promise((resolve) => setTimeout(resolve, retryMs));
  }
}

/** Make chosen paths readable (`rootsFor`), keeping the app's list of folders current. */
export function useGrantChosen() {
  const queryClient = useQueryClient();
  return useCallback(
    async (paths: string[], roots: string[]) =>
      rootsFor(paths, host.desktop, roots, async (chosen) => {
        const granted = await api.grantRoots(chosen);
        queryClient.setQueryData(keys.roots, granted);
        return granted;
      }),
    [queryClient],
  );
}

/** No answer at all, not a refusal: the window gave up waiting (WebKit drops a request at 60 s, as one macOS holds while
    its permission prompt is up), or the engine could not be reached. */
const unanswered = (e: unknown) => !(e instanceof ApiError);

/** Asks for one read of an opened path: one the window gave up on is asked again, so a folder macOS holds for minutes opens
    once it is allowed (r38 tccsim: held 135 s, given up on twice). */
const ASKS = 4;

/** `read`, asked again while it gets no answer at all (`unanswered`), `ASKS` times in all. */
export async function patiently<T>(read: () => Promise<T>, asks = ASKS): Promise<T> {
  for (let i = 1; ; i++) {
    try {
      return await read();
    } catch (e) {
      if (!unanswered(e) || i >= asks) throw e;
    }
  }
}

const failure = (e: unknown): "denied" | "unreadable" | "unanswered" =>
  unanswered(e) ? "unanswered" : e instanceof ApiError && e.reason === "permission" ? "denied" : "unreadable";

/** What a folder is by its own listing: a stack held as a folder, a run's, or a folder. */
function ownKind(listing: Listing): OpenTarget["kind"] {
  if (listing.kind === "volume") return "stack";
  return listing.kind === "run" ? "run" : "folder";
}

/** What `path` is, as the engine lists it in its folder; a chosen folder whose parent may not be read
    (a granted folder outside home, or inside a folder macOS refuses) by its own listing. */
export async function targetOf(path: string, roots: string[], list: (folder: string) => Promise<Listing>): Promise<OpenTarget> {
  if (!rootOf(path, roots)) return { kind: "outside", path };
  let listing: Listing;
  try {
    if (!rootOf(dirname(path), roots)) throw new Error("its folder may not be read");
    listing = await list(dirname(path));
  } catch (e) {
    try {
      return { kind: ownKind(await list(path)), path };
    } catch {
      return { kind: failure(e), path };
    }
  }
  const entry = listing.entries.find((e) => e.path === path);
  if (entry?.kind === "volume" || entry?.kind === "image") return { kind: "stack", path };
  // a run's record (run_config.json) opens its run's folder
  if (entry?.kind === "run" && /\.json$/i.test(path)) return { kind: "run", path: dirname(path) };
  if (entry?.kind === "folder" || entry?.kind === "run") return { kind: entry.kind, path };
  return { kind: entry ? "unsupported" : "unreadable", path };
}

/** macOS's privacy panes, as System Settings opens them from a link: Files and Folders, and Full Disk Access. */
const PRIVACY_PANE = "x-apple.systempreferences:com.apple.preference.security?";
export const FILES_AND_FOLDERS = `${PRIVACY_PANE}Privacy_FilesAndFolders`;
const FULL_DISK_ACCESS = `${PRIVACY_PANE}Privacy_AllFiles`;
/** The folders macOS asks about one by one (System Settings › Privacy & Security › Files and Folders). */
const ASKED_FOLDER = /^\/Users\/[^/]+\/(Desktop|Documents|Downloads)(?:\/|$)/;

/** What to allow when the system refused to let FluoroStats read `path`: a title, what to do, and the
    System Settings pane to open (the Mac app), else null. */
export function deniedHelp(path: string, platform: Platform, desktop: boolean): { title: string; message: string; settings: string | null } {
  const name = basename(path);
  const title = `Allow ${APP_NAME} to read ${name}`;
  if (platform !== "mac") {
    return { title, message: `The system did not let ${APP_NAME} read “${name}”. Check that your account may open it, then open it again.`, settings: null };
  }
  if (!desktop) {
    return {
      title,
      message: `macOS did not let ${APP_NAME} read “${name}”. In System Settings › Privacy & Security › Files and Folders, allow the app you started ${APP_NAME} from (Terminal, say), then open it again.`,
      settings: null,
    };
  }
  const folder = ASKED_FOLDER.exec(path)?.[1];
  if (folder || path.startsWith("/Volumes/")) {
    const item = folder ? `${folder} Folder` : "Removable Volumes (Network Volumes for a shared drive)";
    return {
      title: folder ? `Allow ${APP_NAME} to read ${folder}` : title,
      message: `macOS hasn't let ${APP_NAME} read ${folder ? `your ${folder} folder` : `“${name}”`}. In System Settings › Privacy & Security › Files and Folders, turn on ${item} under ${APP_NAME}, then open “${name}” again.`,
      settings: FILES_AND_FOLDERS,
    };
  }
  return {
    title,
    message: `macOS hasn't let ${APP_NAME} read “${name}”. In System Settings › Privacy & Security › Full Disk Access, turn on ${APP_NAME}, then open “${name}” again.`,
    settings: FULL_DISK_ACCESS,
  };
}

/** How long a folder may take to list before the window says what it waits for: macOS holds the request while its
    permission prompt is up, and the window showed Home with nothing said (r37 desktop-window N1). */
export const SLOW_LISTING_MS = 3000;

/** What a read the system has not answered is waiting for, as a short line: "Waiting for macOS to let FluoroStats read this folder…". */
export const waitingFor = (platform: Platform, what: string) => `Waiting for ${platform === "mac" ? "macOS" : "the system"} to let ${APP_NAME} read ${what}…`;

/** The status line for a folder listing still awaited: plain at first, then what the system holds it for once it has
    taken `SLOW_LISTING_MS` (the Explore panel under a stack whose folder macOS has not let the app read yet). */
export function useListingWait(waiting: boolean): string {
  const slow = useAfter(waiting, SLOW_LISTING_MS);
  return slow ? waitingFor(host.platform, "this folder") : "Waiting for the folder listing";
}

/** Say what to allow for a path the system refused, offering to open the System Settings pane where that is done. */
async function explainDenied(path: string): Promise<void> {
  const help = deniedHelp(path, host.platform, host.desktop);
  const open = help.settings ? await host.confirm({ title: help.title, message: help.message, ok: "Open System Settings", cancel: "Not Now" }) : null;
  if (open === null) await host.notify(help.message);
  else if (open && help.settings) await host.openExternal(help.settings);
}

/** The one target to open among several dropped: a stack first, then a run, then a folder; else the first refusal. */
export function chooseTarget(targets: OpenTarget[]): OpenTarget | null {
  for (const kind of ["stack", "run", "folder"] as const) {
    const hit = targets.find((t) => t.kind === kind);
    if (hit) return hit;
  }
  return targets[0] ?? null;
}

/** A readable folder as the reader knows it: a home folder by that name (never the account's name), else its own name. */
const rootWords = (root: string) => (/^(\/Users|\/home|[A-Za-z]:\\Users)[\\/][^\\/]+[\\/]?$/.test(root) ? "your home folder" : `“${basename(root)}”`);

/** Why a path cannot be opened, in words; null when it can. */
export function refusal(target: OpenTarget, roots: string[]): string | null {
  if (target.kind === "outside") {
    const names = roots.map(rootWords);
    const where = listed(names);
    return `“${basename(target.path)}” is outside ${where}; ${APP_NAME} can open files and folders only inside ${roots.length === 1 ? "it" : "those"}.`;
  }
  if (target.kind === "unsupported") return `${basename(target.path)} is not a stack or a folder ${APP_NAME} can open.`;
  if (target.kind === "unreadable") return `“${basename(target.path)}” could not be read. Check that it is still there, then open it again.`;
  if (target.kind === "denied") return deniedHelp(target.path, host.platform, host.desktop).message;
  if (target.kind === "unanswered") return unansweredText(target.path);
  return null;
}

/** The extensions a file chooser offers for stacks, without dots: every format with its reader installed. */
export function stackExtensions(formats: FileFormat[]): string[] {
  const all = formats.filter((f) => !f.reader_missing).flatMap((f) => f.extensions.map((e) => e.replace(/^\./, "")));
  // the system's choosers match one extension ("tif" covers "ome.tif")
  return [...new Set(all.filter((e) => !e.includes(".")))];
}

/** The stacks whose headers are read to find a folder's usual channels: one request's worth, as the default analysis samples. */
const SAMPLED = 64;

/** The first of `stacks` carrying the channels most of them do (`datasetChannels`, the rule the default analysis reads),
    so a dataset never opens on its odd one out (an add-on stack imaged with other dyes, whose preview fails where its
    neighbours' do not); null when the headers name no usual channel set. */
async function firstUsual(stacks: readonly Entry[], headers: (paths: string[]) => Promise<StackHeader[]>): Promise<string | null> {
  const sampled = stacks.slice(0, SAMPLED);
  const read = await headers(sampled.map((e) => e.path)).catch(() => []);
  const channels = new Map(read.map((h) => [h.path, h.imaging?.channels ?? []]));
  const usual = datasetChannels([], sampled.map((e) => channels.get(e.path) ?? [])).join("\n");
  return usual ? (sampled.find((e) => (channels.get(e.path) ?? []).join("\n") === usual)?.path ?? null) : null;
}

/** The stack a dataset folder opens at: its own first stack (not a blank) with the channels most of them carry, else that
    of its first sub-folder that holds one (a dataset holds one folder per condition, and a folder of blanks is no
    condition: opened on a blank the analysis would follow the folders' names, not the data, r35 real-data D2). A blank
    only when nothing else is there; null when no folder holds a stack. `onSkip` is told of a stack passed over for its odd channels. */
export async function firstStackOf(folder: string, list: (folder: string) => Promise<Listing>, headers: (paths: string[]) => Promise<StackHeader[]>, onSkip?: (skipped: Entry) => void): Promise<string | null> {
  const first = async (l: Listing) => {
    const stacks = folderStacks(l.entries);
    const measured = stacks.filter((e) => !looksLikeBlank(e.path));
    const usual = measured.length ? await firstUsual(measured, headers) : null;
    if (usual && usual !== measured[0]!.path) onSkip?.(measured[0]!);
    return { path: measured.length ? (usual ?? measured[0]!.path) : (stacks[0]?.path ?? null), measured: measured.length > 0 };
  };
  const top = await list(folder);
  const own = await first(top);
  if (own.path) return own.path;
  let blank: string | null = null;
  for (const sub of top.entries.filter((e) => e.kind === "folder").sort((a, b) => naturalCompare(a.name, b.name))) {
    const found = await first(await list(sub.path));
    // a folder with no stack ends the search, as the first one did before; one of blanks only is passed over
    if (found.measured) return found.path;
    if (!found.path) return blank;
    blank ??= found.path;
  }
  return blank;
}

/** Why a dataset did not open on its first stack by name, said beside the stack's place in its folder (r37 desktop-window O2). */
export const startNoteText = (skipped: string) => `“${fileStem(basename(skipped))}” was passed over as the first stack: it was imaged with other channels than most of this folder's stacks.`;

/** What is said of a path whose reads were never answered, however often asked. */
const unansweredText = (path: string) =>
  `${APP_NAME} could not read “${basename(path)}” in time: ${host.platform === "mac" ? "macOS" : "the system"} did not let it, or ${APP_NAME} did not answer. If it asked, allow it, then try again.`;

/** Said of a path never answered, with a Retry (the person may have allowed it meanwhile): whether to read it again. */
async function offerRetry(path: string): Promise<boolean> {
  const text = unansweredText(path);
  const again = await host.confirm({ title: `${APP_NAME} could not read “${basename(path)}”`, message: text, ok: "Retry", cancel: "Cancel" });
  if (again === null) await host.notify(text);
  return !!again;
}

const UNANSWERED = Symbol("unanswered");

/** A folder listed for opening, asked again while it gets no answer (`patiently`). */
const listPatiently = (folder: string) => patiently(() => api.files(folder));

/** `read`, while the window can say what it waits for (`opening`, OpeningNotice); never left up after a way out. */
async function namedOpening<T>(path: string | null, read: () => Promise<T>): Promise<T> {
  const { setOpening } = useApp.getState();
  setOpening(path);
  try {
    return await read();
  } finally {
    if (useApp.getState().opening === path) setOpening(null);
  }
}

/** Open paths from the system: the first that can be opened, or say why none can. */
export function useOpenPaths() {
  const navigate = useNavigate();
  const openStack = useApp((st) => st.openStack);
  const setFolderPath = useApp((st) => st.setFolderPath);
  const setStartNote = useApp((st) => st.setStartNote);
  const roots = useRoots().data?.roots;
  const grant = useGrantChosen();

  // Opens what can be opened; what cannot is said by the function it returns, which runs once the window has stopped saying it waits.
  const openIt = useCallback(
    async (paths: string[]): Promise<(() => unknown) | OpenTarget | void> => {
      // what the user chose here is theirs to open, wherever it is: the app makes it readable first
      let rootList: string[];
      try {
        rootList = await grant(paths, roots ?? (await api.roots()).roots);
      } catch (e) {
        if (!(e instanceof GrantUnanswered)) throw e;
        return () => host.notify(e.message);
      }
      const target = chooseTarget(await Promise.all(paths.map((p) => targetOf(p, rootList, listPatiently))));
      if (!target) return;
      if (target.kind === "denied") return () => explainDenied(target.path);
      if (target.kind === "unanswered") return target;
      const refused = refusal(target, rootList);
      if (refused) return () => host.notify(refused);
      // what was opened is the folder open now (the title's, Experiment's, the next launch's), never the one before
      if (target.kind === "stack") {
        setFolderPath(dirname(target.path));
        setStartNote(null);
        openStack(target.path);
        navigate("/");
      } else if (target.kind === "run") navigate(`/results?path=${encodeURIComponent(target.path)}`);
      else {
        // a dataset opens at its first stack, not in a second chooser; Open Recent lists the dataset, not that stack's condition
        const storage = safeLocalStorage();
        writeRecent(storage, withRecent(readRecent(storage, RECENT_DATASETS_KEY), target.path), RECENT_DATASETS_KEY);
        let skipped: string | null = null;
        // never answered: said, with a Retry, never the library on a folder that was not read
        const stack = await firstStackOf(target.path, listPatiently, api.stackHeaders, (e) => (skipped ??= e.path)).catch((e: unknown) => (unanswered(e) ? UNANSWERED : null));
        if (stack === UNANSWERED) return { kind: "unanswered", path: target.path };
        setStartNote(stack && skipped ? { stack, text: startNoteText(skipped) } : null);
        setFolderPath(target.path);
        // with no stack to open, the dataset open before leaves nothing behind the library (its rail, its date, its preview)
        openStack(stack);
        if (stack) navigate("/");
        else navigate("/", { state: { library: target.path } });
      }
    },
    [roots, grant, openStack, setFolderPath, setStartNote, navigate],
  );

  return useCallback(
    async (paths: string[]) => {
      for (;;) {
        const say = await namedOpening(paths[0] ?? null, () => openIt(paths));
        if (typeof say !== "object") return void (await say?.());
        if (!(await offerRetry(say.path))) return;
      }
    },
    [openIt],
  );
}

/** The system's choosers for a dataset folder or a stack, then open what was chosen (the desktop app; a browser has none). */
export function usePickers() {
  const open = useOpenPaths();
  const { data: formats } = useFormats();
  const stackPath = useApp((st) => st.stackPath);
  const folderPath = useApp((st) => st.folderPath);
  const start = folderPath ?? (stackPath ? dirname(stackPath) : null);

  const pickFolder = useCallback(async () => {
    const path = await host.pickFolder({ title: "Open a dataset folder", start });
    if (path) await open([path]);
  }, [open, start]);

  const pickStack = useCallback(async () => {
    const paths = await host.pickFiles({ title: "Open a stack", filter: { name: "Stacks", extensions: stackExtensions(formats ?? []) }, start });
    if (paths?.length) await open(paths);
  }, [open, formats, start]);

  return { pickFolder, pickStack };
}
