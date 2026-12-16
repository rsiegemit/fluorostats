// A vector PDF of a drawing, written without a library: lines, rectangles, circles and
// paths as PDF paths, text in the PDF's own Helvetica (the figures' typeface, so the
// words keep their place) with Greek letters and math signs from its Symbol font.

/** An affine matrix [a b c d e f], as SVG and PDF both write one. */
export type Matrix = readonly [number, number, number, number, number, number];
/** A colour in 0–255 with its opacity 0–1; null draws nothing. */
export type Paint = { r: number; g: number; b: number; a: number } | null;
export type PathOp = readonly ["M" | "L", number, number] | readonly ["C", number, number, number, number, number, number] | readonly ["Z"];

export type Mark =
  | { kind: "path"; m: Matrix; ops: PathOp[]; fill: Paint; stroke: Paint; width: number; dash: number[]; cap: 0 | 1 | 2 }
  | { kind: "text"; m: Matrix; x: number; y: number; text: string; size: number; bold: boolean; fill: Paint };

/** A CSS colour as computed ("rgb(…)", "rgba(…)", "#rrggbb"), times an opacity; none or fully clear is null. */
export function parseColor(css: string, opacity = 1): Paint {
  const v = css.trim();
  const hex = /^#([0-9a-f]{6})$/i.exec(v);
  if (hex) {
    const n = parseInt(hex[1]!, 16);
    return opacity > 0 ? { r: n >> 16, g: (n >> 8) & 255, b: n & 255, a: opacity } : null;
  }
  const rgb = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:[\s,/]+([\d.]+%?))?\s*\)$/.exec(v);
  if (!rgb) return null;
  const alpha = rgb[4] === undefined ? 1 : rgb[4].endsWith("%") ? parseFloat(rgb[4]) / 100 : parseFloat(rgb[4]);
  const a = alpha * opacity;
  return a > 0 ? { r: +rgb[1]!, g: +rgb[2]!, b: +rgb[3]!, a } : null;
}

/** The Bézier factor that draws a quarter circle. */
const KAPPA = 0.5522847498;

export function circleOps(cx: number, cy: number, r: number): PathOp[] {
  const k = r * KAPPA;
  return [
    ["M", cx + r, cy],
    ["C", cx + r, cy + k, cx + k, cy + r, cx, cy + r],
    ["C", cx - k, cy + r, cx - r, cy + k, cx - r, cy],
    ["C", cx - r, cy - k, cx - k, cy - r, cx, cy - r],
    ["C", cx + k, cy - r, cx + r, cy - k, cx + r, cy],
    ["Z"],
  ];
}

export const rectOps = (x: number, y: number, w: number, h: number): PathOp[] => [["M", x, y], ["L", x + w, y], ["L", x + w, y + h], ["L", x, y + h], ["Z"]];

/** An SVG path's `d` as absolute moves, lines and cubic curves (a quadratic is raised to a cubic; an arc is drawn as its chord). */
export function pathOps(d: string): PathOp[] {
  const tokens = d.match(/[a-zA-Z]|-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/g) ?? [];
  const ops: PathOp[] = [];
  let [x, y, sx, sy, cmd] = [0, 0, 0, 0, ""];
  let last: [number, number] | null = null; // the last control point, for S and T
  let i = 0;
  const num = () => Number(tokens[i++]);
  while (i < tokens.length) {
    if (/[a-zA-Z]/.test(tokens[i]!)) cmd = tokens[i++]!;
    const rel = cmd === cmd.toLowerCase();
    const [ox, oy] = rel ? [x, y] : [0, 0];
    const C = cmd.toUpperCase();
    if (C === "Z") {
      ops.push(["Z"]);
      [x, y, last] = [sx, sy, null];
      continue;
    }
    if (C === "M" || C === "L" || C === "H" || C === "V" || C === "A") {
      if (C === "A") i += 5; // radii, rotation and flags: the chord needs only the end point
      const nx = C === "V" ? x : num() + ox;
      const ny = C === "H" ? y : num() + oy;
      ops.push([C === "M" ? "M" : "L", nx, ny]);
      if (C === "M") [sx, sy, cmd] = [nx, ny, rel ? "l" : "L"];
      [x, y, last] = [nx, ny, null];
    } else if (C === "C" || C === "S") {
      const [x1, y1]: [number, number] = C === "C" ? [num() + ox, num() + oy] : last ? [2 * x - last[0], 2 * y - last[1]] : [x, y];
      const [x2, y2, nx, ny] = [num() + ox, num() + oy, num() + ox, num() + oy];
      ops.push(["C", x1, y1, x2, y2, nx, ny]);
      [x, y, last] = [nx, ny, [x2, y2]];
    } else if (C === "Q" || C === "T") {
      const [qx, qy]: [number, number] = C === "Q" ? [num() + ox, num() + oy] : last ? [2 * x - last[0], 2 * y - last[1]] : [x, y];
      const [nx, ny] = [num() + ox, num() + oy];
      ops.push(["C", x + (2 / 3) * (qx - x), y + (2 / 3) * (qy - y), nx + (2 / 3) * (qx - nx), ny + (2 / 3) * (qy - ny), nx, ny]);
      [x, y, last] = [nx, ny, [qx, qy]];
    } else i++; // an unknown command's number: skipped
  }
  return ops;
}

// Windows-1252 places of the characters above Latin-1 that Helvetica draws (WinAnsiEncoding).
const WIN_ANSI: Record<string, number> = { "€": 0x80, "‚": 0x82, "„": 0x84, "…": 0x85, "‘": 0x91, "’": 0x92, "“": 0x93, "”": 0x94, "•": 0x95, "–": 0x96, "—": 0x97, "™": 0x99 };
// The Symbol font's places of the Greek letters and signs Helvetica lacks.
const GREEK = "αβχδεφγηιϕκλμνοπθρστυϖωξψζ";
const GREEK_AT = "abcdefghijklmnopqrstuvwxyz";
const SYMBOL: Record<string, number> = {
  ...Object.fromEntries([...GREEK].map((g, k) => [g, GREEK_AT.charCodeAt(k)])),
  Δ: 0x44, Φ: 0x46, Γ: 0x47, Λ: 0x4c, Π: 0x50, Θ: 0x51, Σ: 0x53, Ω: 0x57, Ψ: 0x59,
  "−": 0x2d, "→": 0xae, "←": 0xac, "↑": 0xad, "↓": 0xaf, "≥": 0xb3, "≤": 0xa3, "≈": 0xbb, "≠": 0xb9, "∞": 0xa5, "√": 0xd6, "∑": 0xe5, "∂": 0xb6,
};
/** Spaces of other widths drawn as a plain space. */
const SPACES = /[\u00a0\u2000-\u200a\u202f\u205f]/g;

/** A text as runs of one font each: its character codes in that font (Helvetica, or Symbol for Greek and signs). */
export function textRuns(text: string): { symbol: boolean; codes: number[] }[] {
  const runs: { symbol: boolean; codes: number[] }[] = [];
  [...text.replace(SPACES, " ")].forEach((ch) => {
    const cp = ch.codePointAt(0)!;
    const symbol = !(cp < 0x7f || (cp >= 0xa0 && cp <= 0xff) || ch in WIN_ANSI) && ch in SYMBOL;
    const code = symbol ? SYMBOL[ch]! : cp < 0x7f || (cp >= 0xa0 && cp <= 0xff) ? cp : (WIN_ANSI[ch] ?? 0x3f);
    const run = runs[runs.length - 1];
    if (run && run.symbol === symbol) run.codes.push(code);
    else runs.push({ symbol, codes: [code] });
  });
  return runs;
}

/** A PDF string literal of byte codes: brackets and backslashes escaped, bytes past ASCII in octal. */
export const pdfString = (codes: number[]) => `(${codes.map((c) => (c === 0x28 || c === 0x29 || c === 0x5c ? `\\${String.fromCharCode(c)}` : c < 0x20 || c > 0x7e ? `\\${c.toString(8).padStart(3, "0")}` : String.fromCharCode(c))).join("")})`;

const n = (v: number) => (Math.abs(v) < 1e-9 ? "0" : String(Math.round(v * 1000) / 1000));
const pdfColour = (p: NonNullable<Paint>) => `${n(p.r / 255)} ${n(p.g / 255)} ${n(p.b / 255)}`;

/** A page of `width` × `height` drawing units, `scale` points each, on a `background` colour: the whole PDF file as bytes (one char a byte). */
export function buildPdf(marks: Mark[], page: { width: number; height: number; scale: number; background: Paint }): string {
  const alphas = new Map<number, string>();
  const gs = (a: number) => {
    const key = Math.round(a * 1000) / 1000;
    if (!alphas.has(key)) alphas.set(key, `GS${alphas.size}`);
    return `/${alphas.get(key)} gs`;
  };
  const body: string[] = [`${n(page.scale)} 0 0 ${n(-page.scale)} 0 ${n(page.height * page.scale)} cm`];
  if (page.background) body.push(`${pdfColour(page.background)} rg 0 0 ${n(page.width)} ${n(page.height)} re f`);
  for (const mk of marks) {
    body.push(`q ${mk.m.map(n).join(" ")} cm`);
    if (mk.kind === "path") {
      const path = mk.ops.map((o) => (o[0] === "Z" ? "h" : `${o.slice(1).map((v) => n(v as number)).join(" ")} ${o[0] === "M" ? "m" : o[0] === "L" ? "l" : "c"}`)).join(" ");
      const paint = mk.fill && mk.stroke ? "B" : mk.fill ? "f" : "S";
      if (mk.fill) body.push(`${gs(mk.fill.a)} ${pdfColour(mk.fill)} rg`);
      if (mk.stroke) body.push(`${mk.fill ? "" : `${gs(mk.stroke.a)} `}${pdfColour(mk.stroke)} RG ${n(mk.width)} w ${mk.cap} J [${mk.dash.map(n).join(" ")}] 0 d`);
      body.push(`${path} ${paint} Q`);
    } else {
      // the text's frame flips y back, so the glyphs stand upright; each run of one font follows the last,
      // the PDF advancing by the font's own widths (Helvetica, as the figure is set)
      const fill = mk.fill!;
      body.push(`${gs(fill.a)} ${pdfColour(fill)} rg BT 1 0 0 -1 ${n(mk.x)} ${n(mk.y)} Tm`);
      for (const r of textRuns(mk.text)) body.push(`/${r.symbol ? "F3" : mk.bold ? "F2" : "F1"} ${n(mk.size)} Tf ${pdfString(r.codes)} Tj`);
      body.push("ET Q");
    }
  }
  const content = body.join("\n");
  const w = n(page.width * page.scale);
  const h = n(page.height * page.scale);
  const states = [...alphas].map(([a, name]) => `/${name} << /ca ${n(a)} /CA ${n(a)} >>`).join(" ");
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] /Contents 4 0 R /Resources << /Font << /F1 5 0 R /F2 6 0 R /F3 7 0 R >> /ExtGState << ${states} >> >> >>`,
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Symbol >>",
  ];
  let out = "%PDF-1.4\n%âãÏÓ\n";
  const offsets = objects.map((o, k) => {
    const at = out.length;
    out += `${k + 1} 0 obj\n${o}\nendobj\n`;
    return at;
  });
  const xref = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}`;
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return out;
}

/** The file's bytes, one per char of a string `buildPdf` wrote. */
export const pdfBytes = (pdf: string) => Uint8Array.from(pdf, (c) => c.charCodeAt(0));
