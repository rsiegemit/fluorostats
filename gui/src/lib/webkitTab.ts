// WebKit (Safari, and the WKWebView the desktop app is drawn in) moves focus with Tab to text
// fields only, unless the user holds Option or has turned on keyboard navigation; a keyboard
// user could then not reach a single button (WCAG 2.1.1). A control with an explicit tabindex
// is in WebKit's Tab order, so every button and link without one is given tabindex 0: the
// order is the document's, as in any other engine. Controls that set their own tabindex (a
// segmented control's unchosen segments, -1) keep it.

/** The controls WebKit leaves out of plain Tab, when they have no tabindex of their own. */
export const UNTABBED = "button:not([tabindex]):not([disabled]), a[href]:not([tabindex]), summary:not([tabindex])";

/** Whether this is a WebKit engine that is not Chromium's (Safari, WKWebView). */
export const isPlainWebKit = (ua: string = typeof navigator === "undefined" ? "" : navigator.userAgent) => /AppleWebKit/.test(ua) && !/Chrome|Chromium|Edg|Firefox|FxiOS|CriOS/.test(ua);

/** Give every untabbed control under `root` tabindex 0. */
export function tabInto(root: ParentNode): void {
  root.querySelectorAll(UNTABBED).forEach((el) => el.setAttribute("tabindex", "0"));
}

/** In WebKit, keep every control reachable by plain Tab as the page changes; elsewhere nothing. Returns the stop. */
export function tabToEveryControl(doc: Document = document, webkit = isPlainWebKit()): () => void {
  if (!webkit || !doc.body) return () => {};
  let queued = 0;
  const run = () => {
    queued = 0;
    tabInto(doc);
  };
  run();
  const mo = new MutationObserver(() => {
    if (!queued) queued = requestAnimationFrame(run);
  });
  mo.observe(doc.body, { childList: true, subtree: true });
  return () => {
    mo.disconnect();
    cancelAnimationFrame(queued);
  };
}
