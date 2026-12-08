// Number formatting shared by every view: one style for µm, %, fold-changes.

const nf = (digits: number) => new Intl.NumberFormat("en-US", { maximumFractionDigits: digits, minimumFractionDigits: 0 });

/** A number with sensible precision for its size; em dash for missing values. */
export function fmtNumber(v: number | null | undefined, digits?: number): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return "—";
  const a = Math.abs(v);
  const d = digits ?? (a >= 1000 ? 0 : a >= 100 ? 1 : a >= 10 ? 1 : a >= 1 ? 2 : 3);
  return nf(d).format(v);
}

/** A fraction in [0, 1] as a percentage ("13.5 %"). */
export function fmtPercent(fraction: number | null | undefined, digits = 1): string {
  if (fraction === null || fraction === undefined || !Number.isFinite(fraction)) return "—";
  return `${nf(digits).format(fraction * 100)} %`;
}

/** A ratio as a fold-change ("1.86×"). */
export function fmtFold(v: number | null | undefined, digits = 2): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return "—";
  return `${nf(digits).format(v)}×`;
}

/** A value with its unit, separated by a thin space ("37 µm"). */
export function fmtUnit(v: number | null | undefined, unit: string, digits?: number): string {
  const n = fmtNumber(v, digits);
  return n === "—" ? n : `${n} ${unit}`;
}

/** Bytes as a file size ("1.2 GB"). */
export function fmtBytes(bytes: number | null | undefined): string {
  if (bytes === null || bytes === undefined || !Number.isFinite(bytes)) return "—";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let v = bytes;
  let i = 0;
  while (v >= 1000 && i < units.length - 1) {
    v /= 1000;
    i += 1;
  }
  return `${nf(i === 0 ? 0 : 1).format(v)} ${units[i]}`;
}

/** A duration in seconds ("8.2 s", "3 min 05 s"). */
export function fmtDuration(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds)) return "—";
  // Round once, up front, so 119.6 s reads "2 min 00 s", never "1 min 60 s".
  if (Math.round(seconds * 10) / 10 < 60) return `${nf(1).format(seconds)} s`;
  const total = Math.round(seconds);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m} min ${String(s).padStart(2, "0")} s`;
}

/** The deepest folder holding every path (``null`` for none or no shared folder). */
export function commonFolder(paths: string[]): string | null {
  if (!paths.length) return null;
  const split = paths.map((p) => dirname(p).split(/[\\/]/));
  const first = split[0]!;
  let n = first.length;
  for (const parts of split.slice(1)) {
    let i = 0;
    while (i < n && i < parts.length && parts[i] === first[i]) i += 1;
    n = i;
  }
  const shared = first.slice(0, n).join("/");
  return n > 1 && shared ? shared : null;
}

/** The last path component. */
export const basename = (path: string) => path.replace(/[\\/]+$/, "").split(/[\\/]/).pop() ?? path;

/** The folder holding a path. */
export const dirname = (path: string) => path.replace(/[\\/]+$/, "").replace(/[\\/][^\\/]*$/, "") || "/";
