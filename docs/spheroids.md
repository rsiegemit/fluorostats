# Spheroids and dense nuclei

How FluoroStats counts nuclei in a 3D spheroid, places them by shell and depth, and saves
the objects so they can be scored against a ground truth.

## Count the nuclei

Start from the `dense_nuclei` preset. It splits touching nuclei by their shape, a
distance-transform watershed (`--split-seeds distance`). It then redraws each object by
a watershed of the signal from the object's core (`--split-flood intensity`), so the cut
between two nuclei follows the dark gap between them. The other seeds split from the
signal from the start: Blobs (`--split-seeds log`) and Bright peaks (`--split-seeds hmax`).
The app's Preset menu lists every setting the preset fills. The viewer's objects and a
run's saved labels come from this same pipeline.

```bash
fluorostats quant3d --input ./spheroids/ --output ./run/ --preset dense_nuclei
```

`per_file.csv` then has `n_objects`, their density and median equivalent diameter, and
`objects.csv` lists every nucleus.

## Where the nuclei sit: `--spheroid-geometry`

```bash
fluorostats quant3d --input ./spheroids/ --output ./run/ --preset dense_nuclei --spheroid-geometry
```

1. **The outline.** The spheroid is outlined from the foreground (the segmented nuclei),
   not drawn by hand: the mask is closed by a ball whose radius is the larger of the
   nuclei's median equivalent diameter and the median distance between neighbouring
   nuclei's centres, so the gaps between nuclei close, also where they lie apart, while
   the outline keeps the spheroid's shape; holes are filled and the largest piece is the
   spheroid. The hull is built on a grid about a quarter of the median nucleus diameter per
   voxel (never finer than the stack's own voxels), so large stacks stay quick. When that
   piece holds fewer than 90% of the nuclei (nuclei too sparse to outline, or several
   spheroids in the stack), the run says so.
2. **Shells, core to rim.** Every point of the spheroid has a distance in from the
   outline; divided by the deepest point's distance, it runs from 0 at the rim to 1 at the
   core. Five equal-width shells of it are numbered 1 (core) to 5 (rim). Each nucleus is
   placed by its centroid.
3. **Depth bands.** A nucleus's depth is how far its centroid lies below the spheroid's
   top surface in its own column (slice 0 is the top of the stack). Five equal bands run
   from the top to the spheroid's deepest point; band 1 is the top.
4. **Densities.** A shell's (band's) density is its nuclei divided by its share of the
   spheroid's volume, per mm³. The outer shells hold far more volume than the core, so
   densities, not counts, compare core and rim.

What the run adds:

| File | Columns |
|---|---|
| `per_file.csv` | `spheroid_volume_um3`, `spheroid_eq_diameter_um`, `spheroid_core_density_per_mm3`, `spheroid_rim_density_per_mm3` (compared between conditions like every other measure) |
| `objects.csv` | per nucleus: `volume_um3`, `centroid_z_um`, `centroid_y_um`, `centroid_x_um`, `mean_intensity`, `depth_um`, `rim_distance_um`, `centre_distance_um`, `shell` |
| `spheroid_profile.csv` | per stack and shell or band: `profile` (`shell` or `depth`), `bin`, `from`, `to` (normalised for shells, µm for depth), `n_objects`, `volume_um3`, `density_per_mm3` |

A nucleus outside the spheroid (foreground in another piece) keeps its volume, centroid,
intensity and centre distance but has no shell, depth or rim distance, and is in no
shell's count.

### Limits, said in the run's notes

- **Calibration.** µm and mm³ need the file's pixel size and z-step. A file that lacks one
  is measured at 1 µm per pixel (slice), and the run says so: volumes, distances, depths
  and densities are then in pixels. The shells are normalised and still compare.
- **A spheroid cut by the stack.** One that reaches the first slice has its top at or above
  the stack, so depths are lower bounds; one that reaches the last slice continues below,
  so its distances in from the outline (the shells) are biased there. Image the whole
  spheroid where you can.
- **One spheroid per stack.** The largest piece of foreground is the spheroid.
- **The rim reads a little dense.** The outline is drawn round the nuclei themselves, so
  the outermost shell ends at the outermost nuclei rather than past them. On a synthetic
  sphere of 600 uniformly placed nuclei (598 found) shells 2 to 4 read within 8% of one
  another, the core (6 nuclei) 20% lower and the rim about 30% higher. Compare rims between conditions, rather
  than reading a rim higher than its own core as a biological gradient.
- The closing radius (the larger of the median nucleus diameter and spacing), the equal-width shells and the five bins
  are a documented choice, not benchmarked.

## Save the objects and score them

`--save-labels` writes each stack's objects as a label image,
`labels/<subfolder>/<name>.tif` (0 = background, each object its own number; 16-bit, or
32-bit past 65,535 objects). When the file records every axis's size, the image carries
the stack's pixel size and z-step: in the form ImageJ and Fiji read or, past 65,535
objects, as an OME-TIFF with each axis's `PhysicalSize` (X, Y and Z). Score a run against
a folder of annotated label images:

```bash
fluorostats quant3d --input ./spheroids/ --output ./run/ --preset dense_nuclei --save-labels
fluorostats validate ./run/ ./truth/ --batch --pair-by stem --output ./scores/
```

`validation.csv` has, per image, the F1, precision and recall at IoU 0.5, the mean matched
IoU and the mean average precision over IoU 0.5–0.9; `validation_summary.csv` their means
with 95% bootstrap intervals. Add `--strict-f1` for the strict mean F1, `f1_iou50_90`: the
F1 at each IoU from 0.5 to 0.9 in steps of 0.05, averaged (objects matched once, at IoU
0.5), which rewards outlines that fit the true nuclei closely. It is a column of
`validation.csv` and, with `--batch`, a measure of `validation_summary.csv` (and of
`validation_paired.csv` with `--against`); the other scores do not change.

## In the app

- **Explore.** Open a stack, choose "3D network and coverage" (or "2D coverage") and the
  Dense nuclei preset. Once the preview has counted objects, "Outlines show Objects" (beside
  Outlines above the image) draws each object in its own colour on the slice, in the side
  views and in 3D. The five colours are colour-blind-safe, touching objects never share
  one, and every object is outlined, so a split shows without colour too. The line under
  the image names the object under the pointer: its number, volume, diameter and centre
  (in voxels and pixels when the stack has no voxel size). "Found" goes back to everything
  found in one colour. These are the preview's own objects, cut by the code a run uses,
  so the viewer shows what the run counts.
- **Save object labels…** (the viewer's ⋯ menu) saves the preview's objects as a label
  image, exactly as `--save-labels` writes it, calibration included. A preview of a central
  region of a very large stack saves none: preview the whole stack first.
- **Spheroid shells and depth** (in the "Object measures" group of the settings) is
  `--spheroid-geometry`. The run's Summary gains a section, "Nuclei from core to rim": each
  condition's nucleus density per shell, core to rim, and per depth band, mean ± SEM over
  its stacks. The Tables tab lists `objects.csv` (every nucleus, sortable, savable) and
  `spheroid_profile.csv`, and the Methods paragraph on the Record tab describes the shells.
- **Score against ground truth…** is offered above the results of any run that split
  touching objects (the Dense nuclei preset does). If the run saved no label images,
  choosing it says so and scores nothing; when this app ran the job, the dialog also
  offers "Run again, saving the objects", which starts the run again with the same
  settings. The scores include the strict mean F1 and are recorded in the scoring run's
  Record and Methods paragraph.
