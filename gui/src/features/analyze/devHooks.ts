// Development only: lets browser scripts open a stack before the library panel exists.

import { useApp } from "@/app/store";

declare global {
  interface Window {
    __fsOpen?: (path: string | null) => void;
  }
}

if (import.meta.env.DEV && typeof window !== "undefined") {
  window.__fsOpen = (path) => useApp.getState().openStack(path);
}
