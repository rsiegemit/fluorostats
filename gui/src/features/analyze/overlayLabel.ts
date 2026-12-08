// The canvas legend for a preview overlay: what is drawn, with the settings
// that shape it most, in the words the settings form uses.

import { fmtNumber } from "@/lib/format";
import type { PreviewRequest } from "./requests";

const THRESHOLD_NAMES: Record<string, string> = {
  otsu: "Otsu",
  li: "Li",
  isodata: "IsoData",
  triangle: "Triangle",
  yen: "Yen",
  mean: "Mean",
  auto: "Automatic",
  consensus: "Consensus",
};

const asNum = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** "Rounded structures (1.5×, ≥ 20 µm)" or "Segmented signal (Otsu × 0.9)"; null for previews without an overlay. */
export function overlayLabel(req: PreviewRequest): string | null {
  if (req.kind === "domains") {
    const params = (req.body.params ?? {}) as Record<string, unknown>;
    const enrich = asNum(params.enrich);
    const minDiameter = asNum(params.min_diameter_um);
    const parts = [enrich !== null ? `${fmtNumber(enrich)}×` : null, minDiameter !== null ? `≥ ${fmtNumber(minDiameter)} µm` : null].filter(Boolean);
    return parts.length ? `Rounded structures (${parts.join(", ")})` : "Rounded structures";
  }
  if (req.kind === "quant3d") {
    const method = typeof req.body.threshold === "string" ? (THRESHOLD_NAMES[req.body.threshold] ?? req.body.threshold) : null;
    const scale = asNum(req.body.threshold_scale);
    const rule = [method, scale !== null && scale !== 1 ? `× ${fmtNumber(scale)}` : null].filter(Boolean).join(" ");
    return rule ? `Segmented signal (${rule})` : "Segmented signal";
  }
  return null;
}
