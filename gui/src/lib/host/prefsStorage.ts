// The desktop app's remembered state, kept by the engine (/api/prefs, a file in the app's
// data folder) rather than in the page's storage: the page's origin is 127.0.0.1 on a
// new port each launch, and a webview keeps storage per origin. Reads are from memory
// (loaded once before the interface starts); writes go to the engine shortly after.

const FLUSH_MS = 200;

type Changes = Record<string, string | null>;

export class PrefsStorage implements Storage {
  private values: Map<string, string>;
  private pending: Changes = {};
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    initial: Record<string, string>,
    private readonly send: (changes: Changes) => Promise<unknown>,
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
    return Object.keys(changes).length ? this.send(changes).catch(() => undefined) : Promise.resolve();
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

export const sendPrefs = (changes: Changes) =>
  fetch("/api/prefs", {
    method: "POST",
    credentials: "same-origin",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(changes),
  });
