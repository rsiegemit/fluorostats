# Spheroids and dense nuclei

How FluoroStats counts nuclei in a 3D spheroid, places them by shell and depth, and saves
the objects so they can be scored against a ground truth.

## Count the nuclei

Start from the `dense_nuclei` preset, which splits touching nuclei by their signal:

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
   not drawn by hand: the mask is closed by a ball as wide as the nuclei's median
   equivalent diameter, so the gaps between nuclei close while the outline keeps the
   spheroid's shape; holes are filled and the largest piece is the spheroid. The hull is
   built on a grid about a quarter of that width per voxel, so large stacks stay quick.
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
- The closing width (one median nucleus diameter), the equal-width shells and the five bins
  are a documented choice, not benchmarked.

## Save the objects and score them

`--save-labels` writes each stack's objects as a label image,
`labels/<subfolder>/<name>.tif` (0 = background, each object its own number). The image
carries the stack's pixel size and z-step in the form ImageJ and Fiji read, when the file
records them; 16-bit, or 32-bit past 65,535 objects. Score a run against a folder of
annotated label images:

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
