# The Python library

Every analysis the command line and the interface run is a function of the `fluorostats`
package, and so are the statistics and figure tools behind them. This page shows the main
entry points; each function's docstring gives its arguments and what it returns. Install the
package as the [README](../README.md#python-package) shows.

## Load, segment, measure

```python
from fluorostats.io import load_auto
from fluorostats.preprocess import select_green_channel, denoise
from fluorostats.segment import binarize
from fluorostats.metrics_3d import volume_fraction, connectivity_metrics
from fluorostats.skeleton import skeleton_metrics

# Load any supported format (auto-detected)
arr, meta = load_auto("my_sample.czi")

# Extract the fluorescence channel (auto-detects 488nm, FITC, GFP, etc.)
green = select_green_channel(arr, meta["channel_names"])
green = denoise(green)

# Segment — otsu/li/isodata/triangle/yen/mean, or "auto" (picks per histogram) /
# "consensus" (majority vote of all six). Otsu under-segments dim/sparse signal;
# "auto" switches to Li there, "consensus" is a no-guess fallback.
mask = binarize(green, method="otsu", threshold_scale=0.9)

# Measure
print(f"Volume fraction: {volume_fraction(mask):.1%}")
print(f"Connectivity: {connectivity_metrics(mask)}")
print(f"Skeleton: {skeleton_metrics(mask, meta['voxel_size_um'])}")
```

## Further measurements

### Spatial homogeneity and depth (no segmentation needed)

```python
from fluorostats.morphometry import (
    lateral_homogeneity, depth_profile, depth_span, depth_centroid,
)

hom = lateral_homogeneity(green, tiles=8)        # Gini + CV across an 8x8 XY grid
prof = depth_profile(green)                       # mean intensity vs z slice
span = depth_span(green, voxel_size_um=meta["voxel_size_um"])
cent = depth_centroid(green, voxel_size_um=meta["voxel_size_um"])
```

Useful for "is the signal uniformly distributed?" and "how deep do cells penetrate?" questions without committing to a binary mask.

### Depth profiles (probe penetration)

```python
from fluorostats import depth

# mean intensity vs physical depth (slice 0 = surface)
sig   = depth.intensity_depth_profile(vol, meta["voxel_size_um"][0])
blank = depth.intensity_depth_profile(no_fluo_vol, blank_meta["voxel_size_um"][0])

sig = depth.subtract_background(sig, blank)        # depth-matched blank subtraction
sig = depth.normalize_to_surface(sig, n_surface=3) # surface (first 3 slices) = 1
auc = depth.auc_depth(sig.depth_um, sig.normalized, z_min=0, z_max=100)  # µm·units
```

Turns a z-stack into mean-intensity-vs-depth, subtracts a no-fluo control (interpolated depth-for-depth, so blank and signal need not share slicing), normalises to the near-surface signal, and integrates over a physical depth window. Built for probe-penetration / permeability assays (e.g. FITC-dextran diffusion, "does material A retain signal deeper than material B?"). The batch run, `fluorostats depth`, and its manifest are in the [README](../README.md#depth-penetration-profiling).

For stacks that start above the sample or image a tilted surface, find the surface per lateral block and measure depth below the local surface:

**Stacks that start above the sample or image a tilted surface.** Slice 0 is then not the surface, and normalising to it inflates the AUC. Set `"surface": "detect"` in the manifest (or call the functions directly) to find the surface per lateral block and measure depth below the *local* surface:

```python
from fluorostats import surface

smap = surface.surface_map(vol_minus_blank)            # per-(y, x) surface slice; censored / no-sample masks
prof = surface.surface_registered_profile(vol, smap.z_index, z_um, exclude=smap.no_sample)
```

### Tracer-enriched domains

```python
from fluorostats import domains, surface

smap = surface.surface_map(vol)                                     # vol: blank-subtracted (Z, Y, X)
seg = domains.segment_domains(vol, voxel_size_um, smap.gel_mask(vol.shape[0]), enrich=1.5)
tab = domains.domain_table(seg, vol, surface_z_index=smap.z_index)   # size, sphericity, depth, enrichment
part = domains.depth_resolved_partition(seg, vol, surface_z_index=smap.z_index)
```

Finds regions brighter (or darker) than the matrix *around them* in a depth-attenuated tracer volume — e.g. dextran-enriched droplets in a GelMA/ALMA blend — where a global threshold fails. The local matrix level is estimated per slice while ignoring both phases (works when the bright phase is the majority); each domain's edge is drawn at half its own local contrast, so measured size does not depend on how bright it is or on depth; touching domains are split with an anisotropy-aware watershed. Per domain: volume, equivalent diameter, elongation, sphericity, depth below the local surface, a truncation flag, and the inside / surrounding-matrix intensity ratio (enrichment). A homogeneous control returns ~no domains; report a sweep of `enrich` with any result. The batch run is `fluorostats domains` ([README](../README.md#tracer-enriched-domains)).

### Per-object measurements

```python
from fluorostats.objects import (
    label_3d, equivalent_diameters_um, object_density_per_mm3, centroid_homogeneity,
    object_centroids,
)

labels, n = label_3d(mask, min_size=64)   # min_size default is 0 (keep all); 64 shown as an example
diams_um = equivalent_diameters_um(labels, meta["voxel_size_um"])
density = object_density_per_mm3(n, mask.shape, meta["voxel_size_um"])
centroids = object_centroids(labels)
spatial = centroid_homogeneity(centroids, mask.shape, tiles=8)
```

Right tool for nuclei sizing (DAPI), cluster-size distributions, and centroid-based homogeneity checks.

### FOV-normalised densities (digital-zoom-safe)

```python
from fluorostats.metrics_3d import normalise_skeleton_metrics

skel = skeleton_metrics(mask, meta["voxel_size_um"])
skel = normalise_skeleton_metrics(skel, mask.shape, meta["voxel_size_um"])
# adds length_density_um_per_mm3, junction_density_per_mm3, branch_density_per_mm3
```

Use whenever stacks have different voxel sizes — counts/lengths per FOV are not comparable, but per-mm³ densities are.

### Skeleton morphometry (spur pruning + field-standard branchpoints)

```python
from fluorostats.skeleton import skeleton_metrics, prune_skeleton, n_junction_nodes

# Opt-in spur pruning (removes short branches like AnalyzeSkeleton/AngioTool/REAVER)
m = skeleton_metrics(mask, meta["voxel_size_um"], prune=True, min_branch_length_um=5)
m["n_junction_nodes"]   # degree>=3 nodes — the AngioTool/REAVER branchpoint definition
m["n_junctions"]        # junction-to-junction branches (skan convention)
```

Works on 2D or 3D masks. `prune=False` (default) preserves raw skeleton behaviour; `prune=True` removes short spurs before counting so junction/branch counts match the conventions used by Fiji AnalyzeSkeleton, AngioTool, and REAVER. `n_junction_nodes` is the field-standard branchpoint count (degree ≥ 3 nodes).

### Method-comparison / agreement statistics

```python
from fluorostats.agreement import agreement_report, bland_altman, lins_ccc, icc

rep = agreement_report(fluorostats_values, ground_truth, "fluorostats", "manual")
# -> bias, 95% limits of agreement, Lin's CCC, ICC, Spearman, Pearson, MAPE
```

For validating fluorostats (or any method) against ground truth or another tool — Bland-Altman limits of agreement, Lin's concordance correlation coefficient, and ICC(A,1) absolute agreement in one call.

### Live/Dead viability

```python
from fluorostats.viability import (
    live_dead_fractions, live_dead_by_count, viability_depth_profile,
    viability_2d_vs_3d, attenuation_correct,
)

frac = live_dead_fractions(live_channel, dead_channel)   # area-based live/dead fraction + viability
prof = viability_depth_profile(live_channel, dead_channel)  # per-z live/dead — depth gradient
cmp  = viability_2d_vs_3d(live_channel)   # how much a mid-plane / MIP overestimates the true 3D fraction
corr = attenuation_correct(volume)        # per-z normalisation: biological death vs optical decay

# count-based viability — less sensitive to crowding (area under-reports when cells overlap)
cnt  = live_dead_by_count(live_channel, dead_channel, method="all")
#   -> {'n_live_cc', ..., 'viability_maxima', 'consensus': median, 'spread': disagreement, ...}
#      the same flat keys for every method (NaN where a method did not run)
```

Quantifies the Calcein-AM / PI (live/dead) assay in a depth-aware way. In thick 3D samples a single plane or a maximum-intensity projection overestimates viability and misses depth-dependent core death — `viability_2d_vs_3d` measures that overestimation and `viability_depth_profile` exposes the gradient. `live_dead_by_count` counts cells instead of area (via `cc`, `watershed`, peak-counting `maxima` — local maxima above a fraction of the image maximum —, a transparent `auto`, or `all`+consensus); on a published synthetic Live/Dead set with known viabilities the `maxima` mode agrees with the ground truth at CCC 0.987 (MAE 0.016). No single counting mode is universally best — `maxima` excels on crowded single-peak cells, `cc` tolerates noise best — so pick by regime or use `all`.

### Instance-segmentation validation

```python
from fluorostats.validate import instance_f1, average_precision

f1 = instance_f1(pred_labels, gt_labels, iou_threshold=0.5)   # F1, precision, recall, mean IoU
ap = average_precision(pred_labels, gt_labels)                # mean AP over IoU 0.5–0.9 (DSB2018 convention)
```

Score a labeled prediction against a labeled ground truth with the standard DSB2018 / Cell Tracking Challenge instance metrics — lets fluorostats validate itself (or any tool) against reference annotations in-library.

### Splitting touching objects

```python
from fluorostats.objects import watershed_split, clear_border_labels

labels, n = watershed_split(mask, min_distance=5)   # separate touching nuclei/cells
labels, n = clear_border_labels(labels)             # drop partial edge objects for unbiased counts
```

Connected-component labeling merges touching objects; `watershed_split` seeds a distance-transform watershed to separate them (the training-free fix for crowded fields), and `clear_border_labels` removes edge objects that would bias counts. For anisotropic voxels pass `sampling=(dz, dy, dx)`; `min_distance` is then in the same physical units. Dense nuclei whose joint outline has no neck need seeds from the intensity instead: `watershed_split(mask, seeds="log:3", image=intensity, sampling=...)` (Laplacian-of-Gaussian blobs at σ = 3 in the units of `sampling`) or `seeds="hmax:0.1"` (h-maxima of the intensity, h a fraction of its 1–99th percentile range inside the mask).

### Annular morphometry & network organisation

```python
from fluorostats.ring import ring_morphometry
from fluorostats.texture import orientation_anisotropy, mesh_size
from fluorostats.objects import angular_homogeneity, radial_distribution

# tube / vessel cross-section (2D wall mask): lumen, wall, diameters, concentricity
r = ring_morphometry(wall_mask, voxel_size_um=(dy_um, dx_um))   # off-centre / open-ring safe

# fibrous network (e.g. F-actin MIP): alignment + pore scale
o = orientation_anisotropy(image, mask=net_mask)          # coherence 0=isotropic … 1=aligned
gap = mesh_size(net_mask, voxel_size_um=(dy_um, dx_um))       # typical open-gap size

# distribution of points around a centre (last two centroid cols = y, x)
angular_homogeneity(centroids, center)                    # circumferential evenness
radial_distribution(centroids, center, n_bins=3)          # inner→outer shells (n_bins default 8; 3 = thirds)
```

General, assay-agnostic geometry helpers for tubular / networked constructs — see [`examples/keyence_tube_analysis.py`](../examples/keyence_tube_analysis.py) (`geometry="cross_section"` / `"wall"`) for an end-to-end use.

### Spatial sampling & heterogeneity

```python
from fluorostats.spatial import tile_reduce, tile_point_density, slab_reduce, spatial_heterogeneity
from fluorostats.objects import (object_shape_metrics, nearest_neighbor_stats,
                                 object_mask_association)
from fluorostats.texture import orientation_order

# one big FOV -> a grid of sub-region measurements (any reducer)
cov_grid = tile_reduce(net_mask, lambda t: 100 * t.mean(), grid=(5, 5))   # per-tile coverage, %
den_grid = tile_point_density(centroids, mask.shape, grid=(5, 5))         # per-tile object counts
het = spatial_heterogeneity(den_grid)          # {cv, morans_i, n}: uniform vs patchy/clustered

# through-depth structural profile: reduce each axial slab of a volume
centers, coverage_vs_depth = slab_reduce(volume, lambda s: (s > thr).mean(), n_slabs=10)

# per-object shape / point pattern / association
shape = object_shape_metrics(labels_2d, voxel_size_um=(0.4, 0.4))         # elongation/orientation/solidity
nn = nearest_neighbor_stats(centroids, voxel_size_um=(2.5, 0.4, 0.4))     # Clark-Evans clustering
assoc = object_mask_association(centroids, net_mask)                      # do nuclei sit on the network?
align = orientation_order(shape["orientation_deg"], reference_deg=net_angle)  # nucleus↔network alignment
```

`spatial` samples a field at sub-region scale with any callable and scores uniformity (tile-to-tile CV, Moran's I spatial autocorrelation); `objects`/`texture` add point-pattern clustering, object–structure association, and orientation alignment. All are assay-agnostic and used end-to-end in [`examples/keyence_tube_analysis.py`](../examples/keyence_tube_analysis.py).

### Multi-group statistics

Every Mann-Whitney p (the CLI's tables, the GUI's and `stats.mann_whitney`) is exact
by default: the exact permutation distribution of the rank sum, ties included, whenever
the two groups hold 50 values or fewer together, and the tie-corrected normal
approximation above that. With ties and few samples the normal approximation can give a
p below the smallest the sample sizes allow (0.1 for 3 vs 3). For scipy's own choice
instead (exact only without ties and with 8 or fewer per group, the method of fluorostats
0.9 and earlier), set `FLUOROSTATS_MWU_METHOD=scipy` in the environment of the `fluorostats`
command (the run records it as `mwu_method` in `run_config.json`); from Python, call
`stats.use_mwu_method("scipy")` or pass `method="scipy"` to `stats.mann_whitney`.

```python
from fluorostats.stats import (
    stratified_mann_whitney, bootstrap_fold_change_ci,
    stouffer_combine, scheirer_ray_hare, cliffs_delta, bh_fdr,
)

# Stratified Mann-Whitney + BH-FDR across (region × metric)
stats_df = stratified_mann_whitney(
    df, value_cols=["volume_fraction", "length_density_um_per_mm3"],
    group_col="material", group_a="GelMA", group_b="Hybrid",
    strata=["day", "region"],
)

# Distribution-free fold-change interval
ci = bootstrap_fold_change_ci(gelma_vf, hybrid_vf, n_boot=5000)
# {"fold_change_median": 9.5, "ci_low": 2.5, "ci_high": 38.0, ...}

# Pool independent evidence (e.g. across modalities)
pooled = stouffer_combine([p_live_dead, p_immuno])

# Non-parametric 2-way ANOVA on ranks (Scheirer-Ray-Hare)
anova = scheirer_ray_hare(df, value_col="lateral_gini",
                          factor_a="material", factor_b="day")
```

`stats` also holds the small pieces the rest of the library shares, so there is
one implementation of each: `gini` and `coefficient_of_variation` (the `ddof` is
explicit), `bootstrap_mean_ci` (seeded percentile bootstrap of a mean) and
`welch_t` (for contrasts that ask for a parametric test by name).

From the command line, `fluorostats stats` runs these on any results table (see
[All CLI Options](../README.md#all-cli-options)).

### Bootstrap power analysis

```python
from fluorostats.power import bootstrap_power, power_curve, fdr_power_curve

# How many replicates do I need to clear FDR at q < 0.05?
curve = power_curve(samples_a, samples_b,
                    ns=[4, 6, 8, 10, 12, 15, 20], n_sims=1000)

# Joint power under BH-FDR across multiple metrics
multi = fdr_power_curve(samples_per_metric_a, samples_per_metric_b,
                        ns=[4, 8, 12, 20], n_sims=500)
```

From the command line, `fluorostats power` does this from a pilot results table and
reports the smallest n per group that reaches a target power.

### Publication styling

```python
from fluorostats.pubfig import apply_style, PALETTE, group_colors

apply_style("house")                # clean typography, spines, grid, palette
colors = group_colors(["A", "B"])   # one colour per condition, by its order
```

`apply_style("house")` opts every subsequent figure into a modern publication look — call it once at the top of a script. `PALETTE` gives a consistent color story (`group_colors(names)` gives each condition its own color by its order, whatever it is named; a manifest group's `color` overrides, and its `control` group is grey), and `DARK_PALETTE` drives the black-background 3D look below.

For compact multi-panel figures, `fluorostats.pubfig` is the kit the benchmark
figures are built with (and the one figure style of the package): an Okabe–Ito palette, a 5–7 pt type scale, bold panel
letters, image helpers and scale bars, lollipop and Bland–Altman panels, and an
exporter that writes PDF + 600-dpi PNG at the authored size.

```python
from fluorostats import pubfig as F

F.apply_style()
fig, ax = plt.subplots(figsize=(3.5, 2.6))
...
F.panel(ax, "a", "ground-truth recovery")
F.save(fig, "fig1", "figures/")      # figures/fig1.pdf + fig1.png
```

### 3D reconstruction (isosurface, voxel cloud)

```python
from fluorostats.render3d import render_isosurface, render_voxel_cloud, save_isosurface

# Light publication look on a physical-µm grid
save_isosurface(mask, "out/iso.png", voxel_size_um=meta["voxel_size_um"],
                color="#d62728", downsample=(1, 4, 4), scalebar_um=100)

# Dark, smooth, shaded mesh (reference-figure style)
render_isosurface(mask, voxel_size_um=meta["voxel_size_um"],
                  style="dark", smooth_iter=6, shade=True,
                  color="#F5C518", scalebar_um=100)
```

Marching-cubes isosurface on a physical-micrometre grid. `style="dark"` renders on black with a faint box and white scalebar; `smooth_iter` applies Laplacian mesh smoothing for continuous tubes; `shade=True` adds Lambertian per-face shading for depth. `render_voxel_cloud` is a chunky voxel variant. `isosurface_mesh` returns the same surface as vertices (x, y, z in µm) and faces, and `save_mesh(verts, faces, "out/iso.stl")` writes it as OBJ or STL. From the command line: `fluorostats render` ([All CLI Options](../README.md#all-cli-options)).

### Image panels (no segmentation)

```python
from fluorostats.projections import live_dead_mip, mip_grid, layer_split_mip, depth_coded_mip

# Two-channel raw MIP (green live + red dead), gamma + percentile clipped
live_dead_mip(live_channel, dead_channel, ax=ax)

# Grid of MIPs — any cell renderer, any {(row, col): kwargs} mapping
fig = mip_grid(cells, rows=["top", "middle", "bottom"], cols=conditions,
               render_func=live_dead_mip)

# Top vs middle layer split of one volume (depth-resolved comparison)
layer_split_mip(volume, ax_top=ax1, ax_bot=ax2, split=0.5)

# Depth-coded MIP — single-panel 3D intuition via colormap
depth_coded_mip(volume, ax=ax, cmap="viridis")
```

These build the qualitative image panels (raw Live/Dead grids, top-vs-middle layer views, depth maps) straight from the intensity volume — useful alongside the quantitative figures. From the command line: `fluorostats project` ([All CLI Options](../README.md#all-cli-options)).

### Effect-size grids and forest plots

```python
from fluorostats.stats_plots import effect_size_heatmap, forest_plot, modality_panel

effect_size_heatmap(stats_df, "out/heatmap.png",
                    row_col="metric", col_col="region",
                    value_col="cliffs_delta", sig_col="sig_q05")

forest_plot(bootstrap_ci_df, "out/forest.png",
            label_col="metric", center_col="fold_change_median",
            lo_col="ci_low", hi_col="ci_high", log_scale=True)

modality_panel(df, metrics=["volume_fraction", "length_density_um_per_mm3"],
               modality_col="modality", out_path="out/modality.png")
```

From the command line, `fluorostats figure` draws these, condition strips and box
plots and lollipops from a results table ([All CLI Options](../README.md#all-cli-options)).
