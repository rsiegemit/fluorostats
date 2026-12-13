// The desktop app reopens where it was left: the screen, the open stack or folder, the
// analysis tuned in Explore and the experiment being set up. A browser tab starts afresh,
// as a web page does (each launch of `fluorostats gui` is a new address).

import { useEffect, useRef } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useApp } from "@/app/store";
import { useAnalyze } from "@/features/analyze/analyzeStore";
import { newId } from "@/features/experiment/model";
import { api } from "@/api/client";
import { dirname } from "@/lib/format";
import { isMissing } from "@/lib/missing";
import { host } from "@/lib/host";
import { announceMissing } from "@/lib/host/MissingNotice";
import type { Draft } from "@/features/experiment/draft";

export const SESSION_KEY = "fluorostats.session.v1";

export interface Session {
  route?: string;
  stackPath?: string | null;
  folderPath?: string | null;
  analyze?: Pick<ReturnType<typeof useAnalyze.getState>, "analysis" | "owner" | "chosenFor" | "values" | "blanks">;
  /** The experiment being set up, as useExperimentSetup keeps it. */
  experiment?: { draft: Draft } & Record<string, unknown>;
}

export function readSession(storage: Pick<Storage, "getItem"> | undefined): Session {
  try {
    const value: unknown = JSON.parse(storage?.getItem(SESSION_KEY) ?? "{}");
    return value && typeof value === "object" && !Array.isArray(value) ? (value as Session) : {};
  } catch {
    return {};
  }
}

export function writeSession(storage: Pick<Storage, "getItem" | "setItem"> | undefined, patch: Session): void {
  storage?.setItem(SESSION_KEY, JSON.stringify({ ...readSession(storage), ...patch }));
}

/** `draft` with fresh condition and stack ids, so ids made from now on cannot repeat a restored one. */
export function freshIds(draft: Draft): Draft {
  const ids = new Map(draft.conditions.map((c) => [c.id, newId("c")]));
  return {
    ...draft,
    control: draft.control ? (ids.get(draft.control) ?? null) : null,
    conditions: draft.conditions.map((c) => ({ ...c, id: ids.get(c.id)!, stacks: c.stacks.map((st) => ({ ...st, id: newId("s") })) })),
    // each left-out stack takes a fresh id and still names the condition it came from, by that condition's new id
    ...(draft.leftOutStacks ? { leftOutStacks: draft.leftOutStacks.map((x) => ({ ...x, stack: { ...x.stack, id: newId("s") }, from: x.from === null ? null : (ids.get(x.from) ?? x.from) })) } : {}),
  };
}

/** The experiment kept from the last launch (desktop app only), with fresh ids. */
export function recallExperiment<T extends { draft: Draft }>(storage: Pick<Storage, "getItem"> | undefined = host.desktop ? host.storage() : undefined): T | null {
  const kept = readSession(storage).experiment;
  return kept?.draft && Array.isArray(kept.draft.conditions) ? ({ ...kept, draft: freshIds(kept.draft) } as unknown as T) : null;
}

export function rememberExperiment<T extends { draft: Draft }>(kept: T, storage: Pick<Storage, "getItem" | "setItem"> | undefined = host.desktop ? host.storage() : undefined): void {
  writeSession(storage, { experiment: kept as unknown as Session["experiment"] });
}

/** Whether `path` (a folder when `folder`) is still there: its folder lists it. */
async function stillThere(path: string, folder: boolean): Promise<boolean> {
  try {
    const listing = await api.files(folder ? path : dirname(path));
    return folder || listing.entries.some((e) => e.path === path);
  } catch (e) {
    // only a folder that is gone means gone; any other failure reopens it and lets its screen say why
    return !isMissing(e);
  }
}

/** Reopen `path` with `open` when it is still there; else say it is missing. */
async function restoreIfThere(path: string, folder: boolean, open: (path: string) => void): Promise<void> {
  if (await stillThere(path, folder)) open(path);
  else announceMissing(path);
}

/** Restore the last session once, then keep it up to date (desktop app only). */
export function useSession(): void {
  const navigate = useNavigate();
  const location = useLocation();
  const restored = useRef(false);

  useEffect(() => {
    const storage = host.desktop ? host.storage() : undefined;
    if (!storage || restored.current) return;
    restored.current = true;
    const s = readSession(storage);
    // what is gone since is not reopened into an error: the screen it was on comes back without it, and a notice says so
    if (s.stackPath) void restoreIfThere(s.stackPath, false, (p) => useApp.getState().openStack(p));
    if (s.folderPath) void restoreIfThere(s.folderPath, true, (p) => useApp.getState().setFolderPath(p));
    if (s.analyze) useAnalyze.setState(s.analyze);
    if (s.route && s.route !== "/") navigate(s.route, { replace: true });
  }, [navigate]);

  useEffect(() => {
    const storage = host.desktop ? host.storage() : undefined;
    if (!storage) return;
    const stopApp = useApp.subscribe((st, was) => {
      // the store changes with every pointer move; only the open stack and folder are kept
      if (st.stackPath !== was.stackPath || st.folderPath !== was.folderPath) writeSession(storage, { stackPath: st.stackPath, folderPath: st.folderPath });
    });
    const stopAnalyze = useAnalyze.subscribe((st) => writeSession(storage, { analyze: { analysis: st.analysis, owner: st.owner, chosenFor: st.chosenFor, values: st.values, blanks: st.blanks } }));
    return () => {
      stopApp();
      stopAnalyze();
    };
  }, []);

  useEffect(() => {
    const storage = host.desktop ? host.storage() : undefined;
    if (storage && restored.current) writeSession(storage, { route: `${location.pathname}${location.search}` });
  }, [location.pathname, location.search]);
}
