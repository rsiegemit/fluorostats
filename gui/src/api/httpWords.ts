// What a refused request says when the server gave no words of its own: never a bare "500 Internal Server Error".

import { APP_NAME } from "@/lib/appName";

/** What failed, in a sentence, for an HTTP `status` the server sent without a reason of its own. */
export function httpWords(status: number): string {
  if (status >= 500) return `${APP_NAME} hit an error of its own, not one in your data or settings`;
  if (status === 404) return `${APP_NAME} could not find what was asked for`;
  if (status === 413) return "This is too large to show";
  if (status === 401 || status === 403) return `${APP_NAME} did not allow this request`;
  return `${APP_NAME} could not do this`;
}

/** The status line itself ("500 Internal Server Error"), kept as the detail a user can ask for, never the message. */
export const statusLine = (res: { status: number; statusText: string }) => `${res.status} ${res.statusText}`.trim();
