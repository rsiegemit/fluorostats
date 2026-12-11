// WebKit (Safari, and the WKWebView the desktop app is drawn in) moves focus with plain Tab to
// text fields, pop-up menus and disclosure summaries only, unless the user holds Option or has
// turned on keyboard navigation: a keyboard user could then not reach a single button, checkbox
// or slider (WCAG 2.1.1). A control with an explicit tabindex is in WebKit's Tab order, so every
// such control without one is given tabindex 0: the order is the document's, as in any other
// engine. Controls that set their own tabindex (a segmented control's unchosen segments, -1)
// keep it. A native radio group still takes one Tab stop, its checked radio (or its first when
// none is checked): WebKit keeps that rule for radios with a tabindex (measured).

/** Every native control a keyboard user must reach with Tab that WebKit's plain Tab leaves out (measured). */
export const TAB_CONTROLS = ["button", "a[href]", "summary", "input[type=checkbox]", "input[type=range]", "input[type=radio]"] as const;

/** Those controls when they have no tabindex of their own and are not disabled. */
export const UNTABBED = TAB_CONTROLS.map((c) => `${c}:not([tabindex]):not([disabled])`).join(", ");

/** Whether this is a WebKit engine that is not Chromium's (Safari, WKWebView). */
export const isPlainWebKit = (ua: string = typeof navigator === "undefined" ? "" : navigator.userAgent) => /AppleWebKit/.test(ua) && !/Chrome|Chromium|Edg|Firefox|FxiOS|CriOS/.test(ua);

/** Give every untabbed control under `root` tabindex 0. */
export function tabInto(root: ParentNode): void {
  root.querySelectorAll(UNTABBED).forEach((el) => el.setAttribute("tabindex", "0"));
}

/** In WebKit, keep every control reachable by plain Tab as the page changes (a control added,
    or one enabled after it was drawn disabled); elsewhere nothing. Returns the stop. */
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
  mo.observe(doc.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["disabled"] });
  return () => {
    mo.disconnect();
    cancelAnimationFrame(queued);
  };
}
