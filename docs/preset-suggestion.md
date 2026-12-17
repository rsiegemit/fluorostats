# The dense-nuclei preset suggestion

Explore (and Experiment, for a folder's first stack) can suggest the `dense_nuclei` preset
("Dense nuclei (spheroids)") for the 3D and 2D analyses. It is a suggestion only:

- nothing is applied until you press **Apply**, which chooses the preset exactly as the
  Preset menu does; the run then records the preset, and its Record and Methods name it
  as for any preset run;
- **Dismiss** hides it for that folder, remembered in this browser or app;
- it is not shown when the preset is already chosen, or for an analysis without the preset;
- the defaults are unchanged, so a run that does not choose the preset gives the same
  numbers as before.

## What triggers it

`fluorostats.dense_hint` checks the channel the analysis measures. The check is
deterministic and takes well under a second. It looks at up to 12 z-slices spread through
the stack, pooled to about 1 µm a pixel, in a central block at most 192 µm across, and
looks at each slice in the plane, so a coarse z-step does not blur it and a 2D image is
checked the same way.

1. Foreground: Otsu of the lightly smoothed slices, times 0.9 (quant3d's default).
2. Blob scale: the scale-normalised Laplacian of Gaussian at σ = 1.5, 2, 2.5, 3, 4, 5, 6
   and 8 µm; the scale used is the one whose top 1% of responses inside the foreground is
   strongest.
3. Blobs: local maxima of that response inside the foreground that reach a quarter of its
   99th percentile.
4. The suggestion is shown only when all of these hold:

| Measure | Limit |
|---|---|
| blob scale σ (a nucleus about 8.5 to 17 µm across) | 3 to 6 µm |
| blobs found | at least 60 |
| share of blobs whose connected foreground region holds 3 or more blobs (the default joins them) | at least 0.85 |
| median roundness at the blobs (smaller over larger in-plane Hessian eigenvalue) | at least 0.47 |
| median size of those joined regions, in blob areas (π·2σ²) | at least 30 |

A scale at the ends of the range is pixel noise (1.5–2.5 µm) or a smooth field or large
patches (8 µm), not nuclei. Roundness rules out tubes and edges, and the joined share and
region size check that the default threshold merges the blobs.

## How the limits were chosen

The limits were first set on development data only: the CellTouch MaCS training and
validation volumes as positives (all 8 pass, with at least 102 blobs, 0.88 joined, 0.50
round and regions of 33 blob areas, at σ 4–5 µm) and synthetic vessels, gels and
coverage images as negatives (none passes). A check on real vessel, hydrogel, Live/Dead
and dextran stacks, every channel, then found pixel noise (σ 1.5 µm) and one network
(σ 2.5 µm) passing those first limits. The limits were made stricter (σ 3–6 µm, joined
0.85, roundness 0.47, regions of 30 blob areas), after which none of those stacks passes.
The rule is meant to miss some dense samples rather than suggest the preset where it does
not belong.

It does not fire on every sample the preset helps. Dense nuclei that touch in 3D but
rarely within a single slice (such as the synthetic BBBC024 volumes) are missed, because
the check looks at slices in the plane.

## In the interface

`POST /api/preview/preset-hint` takes the preview's `path`, `channel`, `time_points`,
`pixel_size_um` and `z_step_um` and answers `{"preset": "dense_nuclei" | null,
"seconds": …}`. It is a separate request, so a preview never waits for it. The answer is
remembered per stack, modification time, time point, channel and pixel size.
