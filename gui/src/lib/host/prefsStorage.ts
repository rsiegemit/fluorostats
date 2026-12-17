// The desktop app's remembered state, kept by the engine (/api/prefs, a file in the app's
// data folder) rather than in the page's storage: the page's origin is 127.0.0.1 on a
// new port each launch, and a webview keeps storage per origin. Reads are from memory
// (loaded once before the interface starts); writes go to the engine shortly after.

import { api } from "@/api/client";
import { isAborted } from "@/lib/leaving";

const FLUSH_MS = 200;

type Changes = Record<string, string | null>;

export class PrefsStorage implements Storage {
  private values: Map<string, string>;
  private pending: Changes = {};
  private timer: ReturnType<typeof setTimeout> | null = null;
  private warned = false;

  /** `onFail` is told once when a save fails; the changes are kept and sent again with the next one (ERR-2). */
  constructor(
    initial: Record<string, string>,
    private readonly send: (changes: Changes) => Promise<unknown>,
    private readonly onFail: (error: unknown) => void = () => undefined,
  ) {
    this.values = new Map(Object.entries(initial));
  }

  get length(): number {
    return this.values.size;
  }

  key(index: number): string | null {
    return [...this.values.keys()][index] ?? null;
  }

  getItem(key: string): string | null {
    return this.values.get(key) ?? null;
  }

  setItem(key: string, value: string): void {
    this.values = new Map(this.values).set(key, String(value));
    this.queue({ [key]: String(value) });
  }

  removeItem(key: string): void {
    if (!this.values.has(key)) return;
    this.values = new Map([...this.values].filter(([k]) => k !== key));
    this.queue({ [key]: null });
  }

  clear(): void {
    const gone = Object.fromEntries([...this.values.keys()].map((k) => [k, null]));
    this.values = new Map();
    this.queue(gone);
  }

  /** Send what changed now (also before the window goes away). */
  flush(): Promise<unknown> {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    const changes = this.pending;
    this.pending = {};
    if (!Object.keys(changes).length) return Promise.resolve();
    return this.send(changes).then(
      () => undefined,
      (error: unknown) => {
        this.pending = { ...changes, ...this.pending };
        // a save the page dropped as it went (a reload) is no failure to warn of (r43)
        if (isAborted(error)) return;
        if (!this.warned) this.onFail(error);
        this.warned = true;
      },
    );
  }

  private queue(changes: Changes): void {
    this.pending = { ...this.pending, ...changes };
    if (!this.timer) this.timer = setTimeout(() => void this.flush(), FLUSH_MS);
  }
}

/** The engine's saved values, or none when they cannot be read. */
export async function loadPrefs(): Promise<Record<string, string>> {
  try {
    const res = await fetch("/api/prefs", { credentials: "same-origin" });
    return res.ok ? ((await res.json()) as Record<string, string>) : {};
  } catch {
    return {};
  }
}

export const sendPrefs = (changes: Changes) => api.savePrefs(changes);
