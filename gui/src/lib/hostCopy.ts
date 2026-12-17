// The words that name where the page runs. A message about the web engine under the page says "browser" in a browser tab and
// never in the desktop app, whose window is not one (WKWebView, WebView2): each is said here, once, for both. `host.desktop`
// is read when a message is asked for, never when the module loads.

import { APP_NAME } from "./appName";
import { host } from "./host";

/** `browser` in a browser tab, `desktop` in the desktop app. */
const where = (browser: string, desktop: string) => (host.desktop ? desktop : browser);

/** The notice when WebGL 2 is not there: its title, and what to do. */
export const noWebGL = () => ({
  title: where("3D needs WebGL 2, which this browser has turned off", "3D needs graphics acceleration, which this computer has turned off"),
  body: where(
    `Switch to the Slice view to keep working, or open ${APP_NAME} in a current Chrome, Edge or Firefox with hardware acceleration on.`,
    `Switch to the Slice view to keep working, or turn graphics acceleration on in this computer's settings and open ${APP_NAME} again.`,
  ),
});

/** Under a copy-ready text whose copy failed (Record's Methods paragraph). */
export const copyFailedByHand = () => where("Copying was blocked by the browser: select the paragraph and copy it by hand.", "Copying failed: select the paragraph and copy it.");

/** Beside a Copy button whose copy failed (Explore's methods note). */
export const copyFailedInstead = () => where("The browser blocked copying. Select the text and copy it instead.", "Copying failed. Select the text and copy it instead.");

/** A picture that could not be encoded or drawn, for the viewer's and the charts' PNG saves. */
export const pngNotEncoded = () => where("The browser could not encode the PNG.", "The PNG could not be encoded.");
export const imageNotMade = () => where("The browser could not create an image to save.", "The image to save could not be created.");
export const chartNotImage = () => where("this browser cannot draw the chart as an image", "the chart cannot be drawn as an image here");

/** The viewer's decoding of a slice that this engine cannot do. */
export const cannotDecode = () => where("This browser cannot decode images for the viewer.", "The viewer cannot decode images on this computer.");
