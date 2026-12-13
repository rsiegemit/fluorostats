import type { Analysis } from "@/api/types";

/** What one sample of `analysis` is called: an image for an analysis of single 2D images (catalog `planes`), else a stack. */
export const sampleNoun = (analysis: Pick<Analysis, "planes"> | null | undefined): "image" | "stack" => (analysis?.planes === "2d" ? "image" : "stack");

/** What one sample is called in an experiment of `analysis` on files read so far (`imaging`, by path): an image when
    every one is a single plane, whatever the analysis also measures (Live/Dead on 2D images: r15 ood L10); else as
    `sampleNoun`. */
export const dataNoun = (analysis: Pick<Analysis, "planes"> | null | undefined, imaging: ReadonlyMap<string, { shape: readonly number[] }>): "image" | "stack" =>
  imaging.size > 0 && [...imaging.values()].every((im) => im.shape[1] === 1) ? "image" : sampleNoun(analysis);
