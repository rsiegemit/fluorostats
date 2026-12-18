# Segmentation options and presets

This page covers the segmentation settings of `quant3d`, `quant2d`, `render`, `project` and the
Live/Dead manifest that go beyond threshold, scale and size limit, and the presets that fill
them. Every option here defaults to what earlier releases did (off, but for quant2d's
`--opening`, which stays `disk`), so a run that does not ask for one gives the same tables as
before. `fluorostats <command> --help` gives each option's default and range;
the README's [All CLI Options](../README.md#all-cli-options) lists them per command.

## The steps, in order

`segment.segment_channel` runs, for each channel it measures:

1. depth-attenuation correction (3D only, opt-in);
2. Gaussian smoothing (`--sigma`, pixels, in-plane per slice);
3. background correction, a white top-hat per slice (`--bg-radius` in pixels or
   `--bg-radius-um` in µm, opt-in);
4. the threshold (`--threshold`, `--threshold-scale`), and with `--local-block-um` a local
   threshold as well; with `--noise-guard`, a threshold found to lie in the noise is raised
   (see the table);
5. the opening (`--opening`);
6. the size limit (`--min-size` in voxels or pixels, or `--min-size-um3` / `--min-size-um2`).

Counting (`--count-objects`) and splitting touching objects come after. The split's
objects can then be redrawn (`split_refine`), each step opt-in: an intensity flood from each
object's core over the mask grown by a local Otsu threshold (`--split-flood intensity`,
`--split-core-fraction`, `--extent-local-otsu-um`), an in-plane opening of each object
(`--object-opening plane`) and a z-trim (`--z-trim`, 3D only); objects under the size limit
are dropped last. A run whose objects are mostly under twice the size limit is noted
(`near_size_limit`): specks of noise more likely than objects.

## Options

| Option (CLI) | In the app | Manifest (`seg`) | What it does |
|---|---|---|---|
| `--bg-radius-um R` | Background correction radius (µm) | `bg_radius_um` | A white top-hat of about R µm on each slice, the radius converted with the pixel size on y and x (an ellipse when pixels are not square). Set it above the radius of the largest object. Replaces `--bg-radius` (pixels); giving both is refused. 0 = off |
| `--min-size-um3 V` (3D), `--min-size-um2 A` (2D) | Ignore specks smaller than (volume / area) | | Removes objects smaller than V µm³ (A µm²), converted with the voxel (pixel) size and rounded up. Replaces `--min-size` while set; the app then shows the voxel slider disabled, with why. 0 = use `--min-size` |
| `--opening ball\|disk\|none` (3D), `disk\|none` (2D) | Speck removal | `opening` | The clean-up after thresholding: `ball` (3×3×3, erases structures thinner than 3 slices), `disk` (per slice; in 2D a 1-pixel disk), `none` |
| `--attenuation-correction none\|max\|first\|mean` (3D) | Correct for dimming with depth | `attenuation_correction` (top level) | Scales every z-slice's mean to the brightest slice's (`max`), the first slice's (`first`) or the mean of all slices (`mean`) before thresholding (`preprocess.attenuation_correct`), so deep nuclei of a thick sample are not lost to the threshold |
| `--local-block-um B` | Local threshold (µm) | `local_block_um` | A voxel is signal only if it is above the global threshold and also above the Gaussian-weighted local mean over a block about B µm across (`skimage.filters.threshold_local`). For uneven signal such as dense nuclei or a deep spheroid. 0 = off |
| `--split-seeds distance\|log\|hmax` | Split from: Shape / Blobs / Bright peaks | | Where the watershed that splits touching objects starts each object (`objects.watershed_split`). `distance` (Shape) uses the distance-transform peaks that `--split-min-distance-um` sets, so it splits only at a neck between objects. `log` (Blobs) and `hmax` (Bright peaks) seed from the signal itself and split dense nuclei whose joint outline has no neck; they ignore `--split-min-distance-um` and imply `--count-objects` |
| `--seed-sigma-um S` | Blob size (µm) | | `log` seeds' scale: about a nucleus radius / √3 (≈ 1.7) in 3D, / √2 (≈ 1.4) in 2D. Default 3 µm, not benchmarked |
| `--seed-h H` | Peak height | | `hmax` seeds: how far a peak must rise above its saddle to start an object, as a fraction of the 1–99th percentile signal range inside the mask. Higher splits less. Default 0.1, not benchmarked |
| `--split-flood distance\|intensity` | Draw objects by: Shape / Signal | | `distance` (Shape) keeps the split's objects. `intensity` (Signal) redraws them by a watershed of the negative signal from each object's core, so the cut between two nuclei follows the dark gap between them; a part of the mask no core reaches becomes its own object when it touches the threshold's mask. Implies `--count-objects` |
| `--split-core-fraction F` | Core size | | With Signal: an object's core is its voxels at least F (0–1) of its greatest distance from its own edge. Default 0.3 |
| `--extent-local-otsu-um M` | Local threshold margin (µm) | | With Signal: the mask is grown, per object, by the voxels above the Otsu threshold of the object's bounding box widened by M µm on each axis, so a nucleus's dim edge is kept. 0 = off |
| `--object-opening none\|plane` | Smooth object outlines: Off / In each plane | | `plane` opens each object with the one-pixel in-plane cross (never across z), removing one-pixel spurs. Implies `--count-objects` |
| `--z-trim T` (3D) | Trim object tops and bottoms | | Removes each object's z-slices whose area is under T (0–1) of its largest slice's: the axial blur above and below a nucleus. 0 = off. Implies `--count-objects` |
| `--noise-guard/--no-noise-guard` | Guard against a threshold in the noise | | In a mostly empty field the threshold can land in the background's noise. When it lies within half a pixel-noise level of the median (the noise from neighbouring pixels' differences, which cancel smooth signal) and cuts the field into more pieces than objects of the size limit could fill it with, or within one level and into more than twice as many, it is raised in half noise levels to the first at which they could all be objects; the run's notes say so (`noise_guard`). Changes the results only then |

Each of these changes the results (the split options change the counts). A run records
every one in `run_config.json`; the app's Record lists those the run used (the seed
setting only for the seeds that read it), and Methods describes each one that was on and
says nothing of those that were off. The numeric ones, and the choices, can be swept with
"Repeat at other values…" (README, [Graphical interface](../README.md#graphical-interface)).

From Python, the same steps are `segment.segment_channel(..., attenuation_correction=,
local_block_um=, bg_radius_um=, voxel_size_um=)` and
`objects.watershed_split(mask, seeds="log:<sigma>" | "hmax:<h>", image=intensity,
sampling=voxel_size)`, then `split_refine.refine(labels, threshold_mask, intensity,
voxel_size, split_refine.Refine("intensity", 3.0, 0.3, "plane", 0.2), min_size)`; the guard is
`segment.noise_guarded(intensity, threshold_mask, min_size)`.

## Settings in µm on files without a calibration

Lengths, areas and volumes given in µm (`--bg-radius-um`, `--local-block-um`,
`--min-size-um3`, `--min-size-um2`, `--split-min-distance-um`, `--seed-sigma-um`,
`--extent-local-otsu-um`, and the Live/Dead `seg.min_diameter_um`) are converted with each
file's own voxel size. On a file that has no pixel size (or no z-step), they are measured
with 1 µm per pixel (per slice) assumed along that axis, and the run says so in one
`um_in_pixels` note per file, on the console and under `notes` in `run_config.json`:

```
note: A/s1.tif: the file has no pixel size or z-step, so --bg-radius-um, --min-size-um3,
--split-min-distance-um were measured with 1 µm per pixel and per slice assumed, not in the
sample (the 50 µm³ size limit came to 50 voxels); give the pixel size and z-step to measure
them in the sample.
```

The note's fields name the settings (`settings`), the axes assumed (`axes`) and, for a size
limit, the µm³ or µm² given (`size_um3`, `size_um2`) and the voxels or pixels it came to
(`size_voxels`). The background radius and the Live/Dead size limit are in-plane, so a
missing z-step alone does not note them. A Live/Dead size limit on a stack with no pixel
size is not measured so: it is replaced by the default pixel limit, and the note says that
apart (`diameter_um`, `size_px`). The app's Record and Methods state such settings as
applied (a size limit in the voxels it came to, and the axes assumed). To measure them in
the sample, give `--pixel-size-um` and `--z-step-um` (the app asks at Run).

## Presets

`--preset NAME` (`quant3d`, `quant2d`) fills the settings from a named set chosen on data;
any option given as well wins (`--preset dense_nuclei --sigma 1` smooths). `--preset none`
(the default) fills nothing. In the app the preset menu is the first setting under the
analysis, in Explore and Experiment: choosing one fills the form below, every setting
stays editable, and a short line says where the values were chosen and names any setting
changed since. None puts the settings the preset filled back to their defaults.

A run records the preset (`preset` in `run_config.json`). The Record lists it; Methods
names it, its values, where they were chosen and what the run changed. A finished run can
be repeated at another preset, or at None ("Repeat at other values…", the setting
Preset): each repeat sets what that preset fills, as the menu does.

The presets are defined in `src/fluorostats/presets.py`.

### dense_nuclei: Dense nuclei (spheroids)

| Setting | 3D (`quant3d`) | 2D (`quant2d`) |
|---|---|---|
| `--threshold` | `consensus` | `consensus` |
| `--threshold-scale` | 1 | 1 |
| `--sigma` | 0 (no smoothing) | 0 |
| `--bg-radius-um` | 8 | 8 |
| `--opening` | `none` | `none` |
| size limit | `--min-size-um3 50` | `--min-size-um2 16.4` |
| `--split-min-distance-um` | 1 | 1 |
| `--split-seeds` | `distance` | `distance` |
| `--attenuation-correction` | `none` | (3D only) |
| `--local-block-um` | 0 (off) | 0 (off) |
| `--split-flood` | `intensity` | `distance` (off) |
| `--split-core-fraction` | 0.3 | (unused) |
| `--extent-local-otsu-um` | 3 | 0 (off) |
| `--object-opening` | `plane` | `none` |
| `--z-trim` | 0.2 | (3D only) |
| `--noise-guard` | on | off |

The split counts objects, so a run with the preset writes `n_objects`, the density and
`objects.csv` as `--count-objects` does.

**How the values were chosen.** On the CellTouch MaCS training and validation volumes
(Grexa et al., Zenodo 24563346), as the setting with the highest mean 3D instance F1 at
IoU 0.5 against the annotated nuclei; then, on tiles of the same volumes, the refinement of
the split's objects (the intensity flood from cores over a 3 µm local-Otsu extent, the in-plane
opening and the 0.2 z-trim) as the setting with the highest mean F1 over IoU 0.5–0.9. The
dataset's test volumes were not used to choose either. The noise guard was added after the
preset found thousands of noise specks in sparse embryo stacks (BlastoSPIM: seen, so not used
to set it); its limits were checked on the training tiles and on synthetic sparse and dense fields,
and its second branch (one noise level, twice the pieces) was set after a first rule acted on
a held-out HT-29 patch, so for the guard HT-29 is no longer unseen. The refinement is 3D only: in 2D it was not
tuned, and the 2D preset keeps its values. The 2D values are the 3D ones applied to single planes, with the size limit carried
over as the central cross-section of a sphere of 50 µm³ (16.4 µm²); on 2D planes of the
same training and validation volumes no 2D value was clearly better. `--help` and the
run's Methods give this provenance in full.

**Use it** for nuclear stains of densely packed cells in 3D: spheroids, organoids,
dense tissue, where nuclei touch and a global threshold with the default 64-voxel limit
merges them. It is a starting point for counting objects; check the overlays, and where
you have annotations, score the run with `fluorostats validate --batch` (save the labels
with `--save-labels`).

**Do not use it** for:

- vessel, network or fibre stains (the skeleton and coverage measures): it turns smoothing
  and the opening off and subtracts structures wider than about 16 µm;
- nuclei much larger than about 16 µm across, or cells imaged whole: the 8 µm top-hat
  hollows anything wider than its disk; raise `--bg-radius-um` above the largest radius;
- sparse, well separated nuclei: the defaults count them without splitting;
- files without a pixel size: its µm values then count pixels (see above); give the
  pixel size and z-step first.

### The suggestion in the app

Explore can suggest `dense_nuclei` for the 3D and 2D analyses, and Experiment for a
folder's first stack: one line under Preset, "Looks like dense nuclei. Try the Dense
nuclei (spheroids) preset.", with Apply and Dismiss. It is a suggestion only:

- nothing is applied until you press Apply, which chooses the preset as the menu does;
  the run then records the preset, and its Record and Methods name it as above;
- Dismiss hides it for that folder, remembered in this browser or app;
- it is not shown when the preset is already chosen, or for an analysis without it;
- the defaults are unchanged: a run that does not choose the preset gives the same
  numbers as before.

**What triggers it.** `fluorostats.dense_hint` checks the channel the analysis measures,
deterministically and in well under a second. It reads up to 12 z-slices spread through
the stack, pooled to about 1 µm a pixel, in a central block at most 192 µm across, each
slice in the plane (so a coarse z-step does not blur it, and a 2D image is checked alike):

1. foreground: Otsu of the lightly smoothed slices, times 0.9 (quant3d's default);
2. blob scale: the scale-normalised Laplacian of Gaussian at σ = 1.5, 2, 2.5, 3, 4, 5, 6
   and 8 µm, the one whose top 1% of responses inside the foreground is strongest;
3. blobs: local maxima of that response inside the foreground reaching a quarter of its
   99th percentile.

It suggests the preset only when all of these hold:

| Measure | Limit |
|---|---|
| blob scale σ (a nucleus about 8.5 to 17 µm across) | 3 to 6 µm |
| blobs found | at least 60 |
| share of blobs whose connected foreground region holds 3 or more (the default joins them) | at least 0.85 |
| median roundness at the blobs (smaller over larger in-plane Hessian eigenvalue) | at least 0.47 |
| median size of those joined regions, in blob areas (π·2σ²) | at least 30 |

A scale at either end of the range is pixel noise or a smooth field, not nuclei;
roundness rules out tubes and edges; the joined share and region size check that the
default threshold merges the blobs.

**How the limits were chosen.** First on the same MaCS training and validation volumes
(all 8 pass, at σ 4–5 µm, with at least 102 blobs, 0.88 joined, 0.50 round and regions of
33 blob areas) against synthetic vessels, gels and coverage (none passes). A check on real
vessel, hydrogel, Live/Dead and dextran stacks, every channel, then found pixel noise
(σ 1.5 µm) and one network (σ 2.5 µm) passing those first limits, so they were made
stricter, to the values above; none of those stacks passes them. The rule would rather
miss a dense sample than suggest the preset where it does not belong. It misses nuclei
that touch in 3D but rarely within one slice (the synthetic BBBC024 volumes, for example),
since it reads slices in the plane.

The interface asks `POST /api/preview/preset-hint` (the preview's `path`, `channel`,
`time_points`, `pixel_size_um`, `z_step_um`; it answers `{"preset": "dense_nuclei" | null,
"seconds": …}`) apart from the preview, so a preview never waits for it; the answer is
remembered per stack, modification time, time point, channel and pixel size.

## Background correction speed and progress

The top-hat is exact (it matches scikit-image's `white_tophat` voxel for voxel) and its cost
grows with the radius, not the radius squared, so a large radius such as the preset's 8 µm on
fine pixels takes a fraction of a second per plane, where it took several seconds. On a long
stack, the run prints
`<file>: background removed from k of n planes` about every 10 seconds; the app's Running
view shows these lines. Cancelling a run stops it in the middle of a stack.
