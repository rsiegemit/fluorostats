// A page being left (a reload, a new address) and the requests it drops as it goes: aborted, never failures.

let unload: AbortController | null = null;

/** Aborted when the page is left: the requests still on their way are dropped as aborted, which their callers catch, never
    left to the browser to fail as it unloads (WebKit's "access control checks" errors). WebKit cancels a leaving page's
    requests before "pagehide", so "beforeunload" aborts them; and a page being left asks for no more (a queue would start
    the next request as the last is dropped) until it is shown again from the back-forward cache (r14 walk-2 L-f). The app
    asks nothing on leaving, so "beforeunload" is always followed by the page going. */
export function leaving(): AbortController {
  if (unload) return unload;
  const controller = new AbortController();
  unload = controller;
  if (typeof window !== "undefined") {
    for (const event of ["beforeunload", "pagehide"]) window.addEventListener(event, () => controller.abort(), { once: true });
    window.addEventListener("pageshow", (e) => e.persisted && unload === controller && (unload = null), { once: true });
  }
  return controller;
}

/** Whether `error` is a request dropped as the page goes: aborted (an AbortError), or anything that failed once the page
    began to unload (WebKit fails a cancelled request with a TypeError of its own words, r43). */
export const isAborted = (error: unknown): boolean =>
  // a DOMException, which not every engine makes an Error
  (typeof error === "object" && error !== null && (error as { name?: unknown }).name === "AbortError") || (unload?.signal.aborted ?? false);

/** Keep a request the page dropped as it went from surfacing as an unhandled page error, wherever it was asked for: a
    rejection that `isAborted` is handled here, any other left to the browser (r43: a reload aborted a prefs save). */
export function ignoreAbortedRejections(target: Pick<Window, "addEventListener"> = window): void {
  leaving();
  target.addEventListener("unhandledrejection", (e) => {
    if (isAborted((e as PromiseRejectionEvent).reason)) e.preventDefault();
  });
}
