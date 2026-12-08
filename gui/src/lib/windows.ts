// AUC depth windows in words, from the labels runs write into their CSV column
// names and contrasts.csv. Mirrors `depth.window_title` (src/fluorostats/depth.py)
// applied to the window `depth.window_label` made; keep the two in step. A live
// preview gets these titles from the server (`DepthOut.windows`) instead.

/** Python's `%g`: six significant digits, trailing zeros dropped, exponent outside 1e-4…1e6. */
function pyG(x: number): string {
  if (x === 0) return "0";
  const [mantissa, exp] = x.toExponential(5).split("e") as [string, string];
  const e = Number(exp);
  const strip = (s: string) => (s.includes(".") ? s.replace(/0+$/, "").replace(/\.$/, "") : s);
  if (e < -4 || e >= 6) return `${strip(mantissa)}e${e < 0 ? "-" : "+"}${String(Math.abs(e)).padStart(2, "0")}`;
  return strip(x.toFixed(Math.max(0, 5 - e)));
}

const LABEL = /^(-?[\d.]+(?:e[+-]?\d+)?)_(-?[\d.]+(?:e[+-]?\d+)?)um$/;

/** A window label in words: "full" → "full depth", "0_100um" → "0–100 µm"; any other text as it is. */
export function windowTitle(label: string): string {
  if (label === "full") return "full depth";
  const m = LABEL.exec(label);
  return m ? `${pyG(Number(m[1]))}–${pyG(Number(m[2]))} µm` : label;
}

/** The label of a recorded window spec: [0, 100] → "0_100um", "full" or ["full"] → "full"; a label as it is. */
export function windowLabelOf(w: unknown): string | null {
  if (w === "full" || (Array.isArray(w) && w.length === 1 && w[0] === "full")) return "full";
  if (Array.isArray(w) && w.length === 2 && w.every((x) => typeof x === "number")) return `${w[0]}_${w[1]}um`;
  return typeof w === "string" ? w : null;
}
