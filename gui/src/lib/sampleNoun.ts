import type { Analysis } from "@/api/types";

/** What one sample of `analysis` is called: an image for an analysis of single 2D images (catalog `planes`), else a stack. */
export const sampleNoun = (analysis: Pick<Analysis, "planes"> | null | undefined): "image" | "stack" => (analysis?.planes === "2d" ? "image" : "stack");
