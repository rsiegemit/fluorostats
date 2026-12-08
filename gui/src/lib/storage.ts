// Browser storage that may be blocked (private windows, locked-down lab PCs).

/** `window.localStorage`, or undefined where reading it throws (blocked storage). */
export function safeLocalStorage(): Storage | undefined {
  try {
    return window.localStorage;
  } catch {
    return undefined;
  }
}
