// The route the router has committed, as a view leaving it reads it in its cleanup: the page it is leaving for, whatever
// order the browser's history and React's effects run in (r3 L6). Set in the layout phase of the commit that swaps the
// views, which runs before the left view's passive cleanup.

import { useLayoutEffect } from "react";

let committed = typeof window === "undefined" ? "/" : window.location.pathname;

/** The pathname of the route last committed. */
export const committedPath = () => committed;

/** Keep `committedPath` to the router's `pathname`: called once, by the shell every view renders in. */
export function useCommittedPath(pathname: string) {
  useLayoutEffect(() => {
    committed = pathname;
  }, [pathname]);
}
