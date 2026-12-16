// Where the interface remembers things between launches: the browser's localStorage
// (which may be blocked: private windows, locked-down lab PCs), or in the desktop app the
// engine's own store (lib/host/prefsStorage.ts).

import { host } from "./host";

/** The host's storage, or undefined where there is none (blocked storage). */
export function safeLocalStorage(): Storage | undefined {
  return host.storage();
}
