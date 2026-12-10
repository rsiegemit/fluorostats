// AUC depth windows in words, from the labels runs write into their CSV column
// names and contrasts.csv. Mirrors `depth.window_title` (src/fluorostats/depth.py)
// applied to the window `depth.window_label` made; keep the two in step. A live
// preview gets these titles from the server (`DepthOut.windows`) instead.

/** The window keyword for each stack's whole depth: `depth.FULL_WINDOW` (held equal by tests/test_depth.py). */
export const FULL_WINDOW = "full";

/** Python's `%g`: six significant digits, trailing zeros dropped, exponent outside 1e-4…1e6. A recorded
    setting reads this way too, without binary float noise ("0.00277778", not "0.002777777777777778"). */
export function pyG(x: number): string {
  if (x === 0) return "0";
  const [mantissa, exp] = x.toExponential(5).split("e") as [string, string];
  const e = Number(exp);
  const strip = (s: string) => (s.includes(".") ? s.replace(/0+$/, "").replace(/\.$/, "") : s);
  if (e < -4 || e >= 6) return `${strip(mantissa)}e${e < 0 ? "-" : "+"}${String(Math.abs(e)).padStart(2, "0")}`;
  return strip(x.toFixed(Math.max(0, 5 - e)));
}

const LABEL = /^(-?[\d.]+(?:e[+-]?\d+)?)_(-?[\d.]+(?:e[+-]?\d+)?)um$/;
/** One depth, as `depth_tables.retention_column` names it: "240um", "12p5um". */
const DEPTH = /^(\d+)(?:p(\d+))?um$/;

/** A window label in words: "full" → "full depth", "0_100um" → "0–100 µm"; any other text as it is. */
export function windowTitle(label: string): string {
  if (label === FULL_WINDOW) return `${FULL_WINDOW} depth`;
  const m = LABEL.exec(label);
  if (m) return `${pyG(Number(m[1]))}–${pyG(Number(m[2]))} µm`;
  const d = DEPTH.exec(label);
  return d ? `${d[1]}${d[2] ? `.${d[2]}` : ""} µm` : label;
}

/** The label of a recorded window spec: [0, 100] → "0_100um", "full" or ["full"] → "full"; a label as it is. */
export function windowLabelOf(w: unknown): string | null {
  if (w === FULL_WINDOW || (Array.isArray(w) && w.length === 1 && w[0] === FULL_WINDOW)) return FULL_WINDOW;
  if (Array.isArray(w) && w.length === 2 && w.every((x) => typeof x === "number")) return `${w[0]}_${w[1]}um`;
  return typeof w === "string" ? w : null;
}

/** AUC windows as the settings form shows them: [[0, 100], "full"] → "0–100, full". */
export function formatWindows(v: unknown): string {
  if (!Array.isArray(v)) return "";
  return v.map((w) => (Array.isArray(w) ? w.join("–") : String(w))).join(", ");
}

const NUM = String.raw`\d*\.?\d+(?:e[+-]?\d+)?`;
const RANGE = new RegExp(`^(-?${NUM})\\s*(?:-|–|—|to)\\s*(-?${NUM})\\s*(?:µm|um)?$`, "i");

/**
 * A server problem with `auc_windows_um` (manifest.window_problems) in words, or null
 * for any other message. Matched by its opening words, so the server's text stays the source.
 */
export function windowProblem(raw: string): string | null {
  let m: RegExpExecArray | null;
  if ((m = /^auc_windows_um entry (.+?) must be/.exec(raw))) return `${m[1]} is not a depth range: write each range as 0-100 (in µm) or full.`;
  if (raw.startsWith("auc_windows_um must be")) return "Give at least one depth range, for example 0-100, full.";
  if ((m = /^AUC window \[(.+?), (.+?)\] must be/.exec(raw))) return `The depth range ${m[1]}–${m[2]} µm must start at 0 or deeper and end deeper than it starts.`;
  if ((m = /^AUC window (\S+) is given more than once/.exec(raw))) return `The depth range ${windowTitle(m[1]!)} is given more than once.`;
  return null;
}

/**
 * Typed windows → `auc_windows_um`: "0-100" or "0–100 µm" → [0, 100], "full" → "full".
 * Anything else is kept as typed, so the server's check (manifest.window_problems) names it.
 */
export function parseWindows(text: string): unknown[] {
  return text
    .split(",")
    .map((t) => t.trim())
    .filter((t) => t !== "")
    .map((t) => {
      if (t.toLowerCase() === FULL_WINDOW) return FULL_WINDOW;
      const m = RANGE.exec(t);
      return m ? [Number(m[1]), Number(m[2])] : t;
    });
}
