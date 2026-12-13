import type { Analysis } from "@/api/types";

/** What one sample is called, by the one rule (the engine's `in_images` for an analysis whose catalog `planes` is "2d"):
    an image for an analysis of single 2D images, or when every sample is known to be a single plane (`planar`: a run's
    `n_slices`, an experiment's headers); else a stack. */
export const sampleNoun = (analysis: Pick<Analysis, "planes"> | null | undefined, planar = false): "image" | "stack" => (analysis?.planes === "2d" || planar ? "image" : "stack");
