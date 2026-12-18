<p align="center">
  <img src="https://raw.githubusercontent.com/rsiegemit/fluorostats/main/logo.png" alt="FluoroStats" width="500">
</p>

<p align="center">
  <strong>Training-free, reproducible quantification of fluorescence microscopy, on the CPU.</strong>
</p>

---

FluoroStats measures 3D confocal z-stacks and 2D fluorescence images and compares
conditions: coverage and volume fraction, connectivity and skeleton, nuclei counts and
sizes, depth penetration of a dye, Live/Dead viability, and the statistics and figures a
paper needs. Nothing in it is trained: every number is a fixed function of the image and the
settings, so the same files and settings give the same numbers on any computer. It runs on
an ordinary CPU, and can use an NVIDIA GPU when one is available.

It comes in four forms that share one engine:

| Form | For | Start here |
|---|---|---|
| Desktop app (macOS, Windows) | Point-and-click work, no Python needed | [Desktop app](#desktop-app) |
| Local web interface, `fluorostats gui` | The same interface from a Python install | [docs/GUI.md](docs/GUI.md#running-it-from-python) |
| Command line, `fluorostats` | Batch runs and scripts | [Quick start](#quick-start-command-line) |
| Python library | Your own analyses | [docs/python-api.md](docs/python-api.md) |

**Contents:** [Install](#install) ·
[Quick start](#quick-start-interface) ·
[What it measures](#what-it-measures) ·
[Commands](#commands) ·
[Outputs and reproducibility](#outputs-and-reproducibility) ·
[Tuning](#tuning) ·
[Depth, domains and Live/Dead](#depth-domains-and-livedead) ·
[Supported formats](#supported-formats) ·
[All CLI options](#all-cli-options) ·
[Citing](#citing) ·
[Benchmark data](#benchmark-data)

**Guides:** [the interface](docs/GUI.md) ·
[segmentation options and presets](docs/SEGMENTATION.md) ·
[spheroids and dense nuclei](docs/spheroids.md) ·
[the Python library](docs/python-api.md) ·
[benchmark baselines](benchmarks/VALIDATION.md)

## Install

### Desktop app

The desktop app carries its own copy of the engine, so it needs no Python. Download the
installer for your computer from the
[latest release](https://github.com/rsiegemit/fluorostats/releases/latest):

| Computer | File |
|---|---|
| Mac with Apple silicon (M1 and later), macOS 11 or newer | `FluoroStats_<version>_aarch64.dmg` |
| Mac with an Intel processor, macOS 11 or newer | `FluoroStats_<version>_x64.dmg` |
| Windows 10 or 11, 64-bit | `FluoroStats_<version>_x64-setup.exe` |

On a Mac, open the `.dmg` and drag FluoroStats into Applications. On Windows, run the
installer: it installs for your user only, without asking for an administrator. Uninstall it
from Settings › Apps › Installed apps.

The builds are not signed yet, so the first launch needs one more step:

- **macOS:** opening it says *“Apple could not verify ‘FluoroStats’ is free of malware…”*.
  Click **Done**, open **System Settings › Privacy & Security**, scroll to *“‘FluoroStats’
  was blocked to protect your Mac”*, click **Open Anyway**, then **Open Anyway** again and
  enter your password. Later launches open directly.
- **Windows:** the installer may show *“Windows protected your PC”* (SmartScreen). Click
  **More info**, then **Run anyway**.

The app updates itself. It checks GitHub for a newer version when it opens and once a day.
When there is one it says *“FluoroStats X is available”* with what changed, and installs it
only when you click **Update now** (**Later** asks again next time). **Check for Updates…**
asks at once: it is in the FluoroStats menu on a Mac, in Help on Windows, and in Settings.
The app computes on the CPU only.

### Python package

FluoroStats needs Python 3.11 or newer. It is not on PyPI; install it from GitHub, either
directly:

```bash
pip install "fluorostats @ git+https://github.com/rsiegemit/fluorostats.git"
```

or from a clone, which the benchmark scripts and the web interface need:

```bash
git clone https://github.com/rsiegemit/fluorostats.git
cd fluorostats
pip install -e .
```

With [uv](https://docs.astral.sh/uv/), the same commands are `uv pip install ...` in a
virtual environment (`uv venv`).

TIFF, OME-TIFF, PNG, JPEG and BMP are read out of the box. Extras add the rest:

| Extra | Adds |
|---|---|
| `olympus` | Olympus FluoView `.oib`, `.oif` |
| `zeiss` | Zeiss ZEN `.czi` |
| `nikon` | Nikon NIS-Elements `.nd2` |
| `leica` | Leica LAS X `.lif` |
| `all` | all four readers above |
| `gui` | the server of the local web interface (`fluorostats gui`; see [docs/GUI.md](docs/GUI.md#running-it-from-python)) |
| `gpu` | GPU acceleration on an NVIDIA GPU with CUDA 12 ([below](#gpu-acceleration)) |
| `dev` | tests and linters |

```bash
pip install -e ".[all]"                                                             # from a clone
pip install "fluorostats[all] @ git+https://github.com/rsiegemit/fluorostats.git"   # without cloning
pip install "fluorostats[gui] @ git+https://github.com/rsiegemit/fluorostats.git"
```

`desktop/engine-requirements.txt` pins one tested environment for Python 3.13, every extra
at the versions the desktop app ships: `pip install -r desktop/engine-requirements.txt`
before installing fluorostats gives exactly that environment.

### GPU acceleration

FluoroStats needs only a CPU. On a computer with an NVIDIA GPU (CUDA 12), the `gpu` extra
(CuPy and cuCIM) lets the analyses run their heaviest array steps there:

```bash
pip install -e ".[gpu]"
```

`quant3d`, `quant2d`, `depth`, `domains` and `viability` then take `--device auto|cpu|gpu`
(default `auto`: the GPU when one is found, else the CPU; `gpu` is refused when there is
none), and the interface has the same choice in Settings ›
Computing, which also names the GPU or says "no supported GPU found". `render` and `project`
have no `--device`: with `FLUOROSTATS_DEVICE=gpu` in the environment they use a GPU only
when one is available, and otherwise run on the CPU without an error. The desktop app
always computes on the CPU: its engine does not carry CUDA.

The GPU takes the in-plane Gaussian denoise, the top-hat background correction, the
opening after thresholding, connected-component labelling and the small-object filter,
object sizes and centroids, the Euler number and skeleton neighbour counts, the
distance transform (distances only) and the domains analysis's binary morphology and
percentile filter. On the agreement benchmark (`benchmarks/results/b_gpu_agreement.csv`,
every table and label image of every analysis run both ways) the counts, labels and masks
matched the CPU's exactly and intensities agreed to rounding (the Gaussian sums in another
order). That is what was measured, not a guarantee: a voxel right at the threshold can fall
the other way. With `auto`, the default, a run on a computer with the `gpu` extra may
therefore differ from a CPU run in the last digits; `--device cpu` gives the CPU's results
exactly. These stay on the
CPU: the threshold itself (its histogram), the local threshold, the depth-attenuation
correction and the Laplacian-of-Gaussian and h-maxima seeds of `--split-seeds` (all run
the same on every device), the watershed and peak finding (cuCIM has no
watershed; peaks follow the smoothed intensities to the last bit), the 3D skeleton (cuCIM
has none), the nearest-object lookup of the distance transform (the GPU breaks ties between
equally near voxels otherwise), the depth profiles (summed in a fixed order) and the
statistics. A stack the GPU has no memory for is computed on the CPU, with a warning.
Several stacks at once (`--workers`) share the one GPU. A run's Record in the interface says where it
computed, and for a GPU run the Record and Methods name the GPU and its CuPy and cuCIM versions.

## Quick start: interface

1. Put each condition's stacks in a folder of its own (see the layout
   [below](#quick-start-command-line)), or name the files by condition (`A_1`, `A_2`, `B_1`).
2. Open the desktop app (or run `fluorostats gui`) and click **Open a folder…**.
3. **Explore**: open a stack, choose an analysis (for example "3D network and coverage"),
   and adjust its settings while the preview shows what will be measured. For densely packed
   nuclei, choose the Preset **Dense nuclei (spheroids)**; the app suggests it when a stack
   looks like one.
4. **Experiment**: **Fill from a folder** makes one condition per sub-folder. Give each
   condition its blank if the analysis takes one, then **Run the experiment**.
5. **Results**: **Summary** charts the measures and the comparisons between conditions;
   **Tables** holds every table; **Figures** the figures; **Record** the settings, version
   and a Methods paragraph to copy into your paper. **Export** saves everything as one .zip.

From a finished run you can repeat it at other values of one setting, score its objects
against ground-truth labels, compare conditions, test a trend, plan a sample size or make a
figure. The full guide: [docs/GUI.md](docs/GUI.md).

## Quick start: command line

Put each condition in its own folder, with the replicate files inside:

```
my_experiment/
  GelMA/
    sample1.oib
    sample2.oib
    sample3.oib
  Hybrid/
    sample1.oib
    sample2.oib
    sample3.oib
```

Then run:

```bash
fluorostats quant3d --input ./my_experiment/ --output ./results/
```

This writes, in `results/`:

- `per_file.csv`: every measure of every file;
- `per_condition.csv`: each condition's mean, SD and median over its replicates;
- `overlays/`: a QC overlay of each file (the segmentation in magenta on the image);
  look at these first;
- `plots/`: the comparison plots, a summary panel and `pvalues.csv` (Mann-Whitney U,
  Cliff's δ and Benjamini–Hochberg q between every pair of conditions);
- `run_config.json`: the record of the run (see
  [Outputs and reproducibility](#outputs-and-reproducibility)).

For 2D images use `quant2d`. Run with the defaults, check the overlays, then
[tune](#tuning) if needed.

## What it measures

| Command | Data | What it gives |
|---|---|---|
| `quant3d` | A folder of 3D z-stacks (bioprinted constructs, tissue, organoids, spheroids) | Volume fraction; connectivity (Euler number, largest-component fraction); skeleton length, branches and junctions; coverage uniformity (tile CV, Moran's I). Opt-in: object counts, sizes and shapes, densities per mm³, spacing and clustering, radial and angular position, association with a second channel, texture, how evenly the intensity spreads across the field and through depth, nuclei by spheroid shell and depth |
| `quant2d` | A folder of 2D images (monolayer coverage, wound healing, nuclei) | Area fraction; cluster count and size; largest-component fraction; coverage uniformity. Opt-in: as `quant3d` in 2D, plus tube cross-section morphometry (`--ring`) |
| `depth` | Tracer-soaked z-stacks with no-dye blanks, from a manifest | Mean intensity against depth (blank-subtracted, surface-normalised), area under it per depth window, a penetration constant λ, optional local surface detection |
| `domains` | Tracer-soaked z-stacks, from a manifest | Regions brighter than the material around them: number, size, shape, depth and enrichment |
| `viability` | Two-channel Live/Dead z-stacks, from a manifest | Live and dead coverage, viability by area and by cell count, cells per mm², optional viability against depth, and how much a 2D projection overstates 3D |
| `stats`, `power` | Any results table | Pairwise Mann-Whitney U with Cliff's δ and BH-FDR, Welch's t on request, stratified tests with Stouffer's Z, Scheirer-Ray-Hare, bootstrap intervals, trends across ordered groups; bootstrap power and sample size |
| `agreement`, `join` | A table with two methods' values per sample | Bland-Altman bias and limits, Lin's CCC, ICC(A,1); `join` adds a second table's columns first |
| `validate` | Label images and their ground truth | Dice, instance F1, precision, recall, mean IoU, average precision; whole runs with bootstrap intervals |
| `figure`, `project`, `render` | A results table, or one stack | Publication figures, projection panels, 3D renders and meshes |
| `formats` | | Which file readers are installed |
| `gui` | | The local web interface |

## Commands

`fluorostats --help` lists the commands and `fluorostats <command> --help` every option
with its default. Every option is also listed under [All CLI options](#all-cli-options).

```bash
# 3D z-stacks and 2D images
fluorostats quant3d --input ./my_experiment/ --output ./results_3d/
fluorostats quant2d --input ./endothelial_images/ --output ./results_2d/

# densely packed nuclei (spheroids, organoids), saving the objects as label images
fluorostats quant3d --input ./spheroids/ --output ./run/ --preset dense_nuclei --save-labels
# ...and where each nucleus sits: shells from core to rim, bands below the top
fluorostats quant3d --input ./spheroids/ --output ./run_geo/ --preset dense_nuclei --spheroid-geometry

# depth penetration, tracer-enriched domains, Live/Dead: driven by a JSON manifest
fluorostats depth ./my_experiment/manifest.json
fluorostats domains ./gels/manifest.json
fluorostats viability ./livedead/manifest.json

# figures: from a results table, from one stack's projections, or a 3D render
fluorostats figure strip ./results_3d/per_file.csv --metric volume_fraction --output ./figures/
fluorostats project ./my_experiment/GelMA/sample1.oib --output ./panels/
fluorostats render ./my_experiment/GelMA/sample1.oib --output ./render/ --mesh stl

# statistics on any results table; a trend across ordered conditions (a time course, a dose series)
fluorostats stats ./results_3d/per_file.csv --output ./stats/
fluorostats stats ./results/auc_per_stack.csv --analysis trend --order 4h,12h,24h,72h --output ./trend/
# with λ, test only accepted fits' λ (other measures keep every row)
fluorostats stats ./results/auc_per_stack.csv --analysis trend --order 4h,12h,24h,72h \
  --metric lambda_um --metric auc_normalized_0_200um --measure-where lambda_um:lambda_fit_ok=1 --output ./trend_lambda/
# replicates needed per group, from a pilot run
fluorostats power ./pilot/per_file.csv --output ./power/ --reference Control --fdr

# do two methods agree? (one row per sample, a column per method)
fluorostats agreement ./counts.csv --a fluorostats --b manual --by condition --output ./agreement/
# manual counts in their own sheet: add them to a run's per-sample table first
fluorostats join ./results/domains_per_stack.csv ./manual_counts.csv --on group --on stack --output ./joined/
fluorostats agreement ./joined/joined.csv --a n_domains --b manual --output ./agreement/

# segmentation accuracy against a ground truth (label images or stacks of the same shape)
fluorostats validate ./pred_labels.tif ./truth_labels.tif --iou 0.5 --output ./validation/
# a whole run's objects against a folder of ground truths, matched by name
fluorostats quant2d --input ./nuclei/ --output ./run/ --count-objects --save-labels
fluorostats validate ./run/ ./truth/ --batch --strict-f1 --output ./scores/
# ...or against the data folder itself, its label images named apart (image-labels_7 for image-final_7)
fluorostats validate ./run/ ./data/ --batch --pair-by stem --output ./scores/
# ...and paired against a second segmentation of the same images
fluorostats validate ./run/ ./truth/ --batch --against ./other_tool_labels/ --output ./scores_vs/
```

What `stats`, `power`, `agreement`, `join` and `validate` write is under
[All CLI options](#all-cli-options).

### Options every analysis command takes

`quant3d`, `quant2d`, `depth`, `domains` and `viability` all take:

| Option | What it does |
|---|---|
| `--workers N` | Stacks analysed at once, each in its own process. Default `auto`: the smallest of the CPU count, the number of stacks and a memory cap (half the computer's physical memory divided by 56 × the largest stack's size on disk, the measured peak memory of analysing one stack; 1 where the memory size is unknown). `--workers 1` analyses them one after another. Results are identical whatever it is; the count used is recorded in `run_config.json` as `workers`, and whether it was chosen automatically as `workers_auto`. Each worker's native thread pools (BLAS, OpenMP) are capped to its share of the cores (the CPU count divided by the workers), unless `OMP_NUM_THREADS`, `OPENBLAS_NUM_THREADS` or `MKL_NUM_THREADS` is set, which is then kept. A worker stopped from outside (killed, or out of memory) ends the run with `Error: a worker process was stopped from outside before it finished`: no table was written, though overlays or labels of finished stacks may exist; run it again, with fewer workers if it recurs |
| `--overwrite` | Replace files in the output folder that another tool or the user wrote (default: refuse) |
| `--device auto\|cpu\|gpu` | Where the heavy image steps run ([GPU acceleration](#gpu-acceleration)). Default `auto`: an NVIDIA GPU when one is set up, else the CPU; `gpu` is refused without one. Unset, a manifest's `device` field chooses, else the `FLUOROSTATS_DEVICE` environment variable (which the interface's Settings › Computing sets for its runs), else `auto`. The device used, and on the GPU its name and the CuPy and cuCIM versions, are recorded in `run_config.json` |

## Outputs and reproducibility

### What a run writes

A `quant3d` or `quant2d` run writes into its `--output` folder:

- `overlays/` — a QC overlay of each image (grey intensity, magenta segmentation): check
  these first
- `per_file.csv` — measurements for every file, plus which channel was measured
  (`channel_used`) and whether each voxel size came from the file or is the 1.0 µm
  placeholder (`voxel_size_source`)
- `per_condition.csv` — summary statistics grouped by condition, in the order the plots
  draw them (`--plot-order`, else the conditions' reading order: `5` before `10`, `10 nM`
  before `1 µM`)
- `plots/summary_panel.png` — all metrics in one composite figure
- `plots/pvalues.csv` — statistical comparisons (available when replicates are present):
  two-sided Mann-Whitney U, Cliff's δ and Benjamini–Hochberg q-values, which the
  summary panel's stars use; pairs that cannot be tested are listed with a `reason`.
  The columns of the opt-in analyses (object shape, spacing, spread, radial position,
  association, texture, intensity morphometry, ring) are summarised per condition but
  not tested here, so asking for them never moves the q-values of the standard
  metrics; test them with `fluorostats stats per_file.csv --metric COLUMN`
- `run_config.json` — the tool, parameters, package versions and code commit that produced the
  folder and the files it read. A run first writes it as a marker
  (`{"tool": ..., "status": "incomplete"}`) and replaces it with the full record
  (`"status": "complete"`) when it finishes, so a folder an interrupted or failed run left
  says so and is still recognised as that tool's on rerun. When every file fails, the
  run writes only `failures.csv` and the marker
- `failures.csv` — only when a file could not be read or measured: the file and the error; the
  other files are still measured and the command exits with status 1. An empty file, a
  file that is not a TIFF and a truncated or damaged TIFF are named as such (a cut-short
  stack is never read as fewer slices), and `quant3d` refuses a 2D image (one plane) with
  the reason: measure 2D images with `quant2d`

### How files become samples and conditions

<details>
<summary>Blanks, plate wells, date folders, channels saved as files, mixed calibration</summary>

Every file found is measured as a sample, whatever its name: a file is never left out
because it is called `control` or `blank`, since a Control condition's samples may well be.
To leave files out, such as blanks (no-dye controls) beside the samples, name each with
`--leave-out FILE` (repeatable); they are named on the console and recorded under
`blanks_left_out` in `run_config.json`. A file whose name says it holds no dye (`blank`,
`unstained`, `no fluo`, `ohne Farbstoff`: the words of `blank_words.json`) is measured all
the same, and a `blank_named` note in the run record and the log says so, naming
`--leave-out`; under `--condition-from filename` it stands as a condition of its own, never
a replicate of another. A name with a word that may say it (`blanco`, `leer`, `NC`: the
`maybe` list) is measured too, with a `blank_maybe` note. The interface asks before a run whose files look like blanks, and
passes the answer this way.
Under folders named like dates or batches (`2026-03-01`, `batch 2`, `Plate 1`), a run says when the file names read
as conditions across them (`Ctrl_1` ... `Drug_2` in each), and `--condition-from filename` groups them so. Names that only
number the samples are no conditions: a bare number, a replicate or sample word with its number (`rep1`, `s2`), or one
word whose number is all that differs (`sample1`, `sample2`; `a1`, `a2`). A plate well (`A1`, `B12`: a capital row
letter and its column) is never read as a sample number, and never pooled by its row: each well is a condition of
its own (`A1`, `A2`, `B1`), which the run says. When the plate layout puts one condition in each row or column, name
the conditions with `--conditions` (in the interface, put each row's or column's wells into one condition after the
split).
Some layouts would be measured as something else, so the run says so. The files macOS leaves
in a zip (`._name.tif` forks, the `__MACOSX` folder) are no images and are left out, named on
the console. A condition that `--condition-from parent` (or `grandparent`) names for
two or more different folders (`Ctrl/day 1` and `Drug/day 1`) is one condition, and a
`conditions_pooled` note says which folders it pools. Fields saved one file per channel
(`Ctrl1_C0.tif`, `Ctrl1_C1.tif`) are refused: each channel would count as a replicate of the
others; leave out the channels not to measure with `--leave-out`, or name the files with
`--conditions`. When some files have a pixel size or z-step and some do not, a `mixed_units` note
says the two cannot be compared: the measures in µm stay in `per_file.csv` (or the
per-stack table) and are left out of the summaries, plots and tests, while the measures with no
unit (fractions, counts) are compared; `depth`, whose measures are all in µm, refuses such a
run. Give the files without one the pixel size (or z-step) they lack to compare them all. A run in which no file has a pixel size has no `_um2`
columns (`mean_cluster_area_px` holds its areas).
To name the conditions yourself, for example in a flat folder, give `--conditions FILE`,
a JSON file with a manifest's `groups` (each a `name`, its `stacks` as `[{"path": ...}]`,
and optionally `control` and `color`) in place of `--condition-from`: only the files it
names are measured, the plots follow its order and colours, and the groups are recorded
under `resolved.groups` in `run_config.json`. The interface writes this file when a
folder analysis runs on an experiment's conditions.

</details>

### Notes and warnings

Watch the console too: fluorostats warns, rather than guessing silently, when a
file lacks calibration, when the channel is chosen by position because no name
matched a dye, or when extra axes (time points, scenes) are dropped. Settings given in µm
(`--bg-radius-um`, `--min-size-um3` and the others) on a file with no pixel size or z-step
are measured with 1 µm per pixel or slice assumed, and a `um_in_pixels` note names them and
the axes ([docs/SEGMENTATION.md](docs/SEGMENTATION.md#settings-in-µm-on-files-without-a-calibration)).

### Reproducibility

- **The record.** Every command finishes by writing `run_config.json`: the command, every
  setting (including those a preset filled), the files it read, the fluorostats version
  and code commit, the versions of the libraries it used, the device it computed on, and
  every note. A run repeated with the same files and settings on the CPU gives the same
  tables.
- **The Methods paragraph.** In the interface, a run's Record tab gives a Methods paragraph
  written from that record: the analysis, the settings that were on, the preset and where
  its values were chosen, the statistics and the software version. Copy it into your paper
  and check it against what you did.
- **The command.** Each interface run is a `fluorostats` command, so a run made by clicking
  can be repeated from a terminal.
- **Statistics.** Every Mann-Whitney p is exact by default (the exact permutation
  distribution, ties included, for up to 50 values in the two groups together; the
  tie-corrected normal approximation above that). `FLUOROSTATS_MWU_METHOD=scipy` gives
  scipy's own choice instead, the method of fluorostats 0.9 and earlier; the run records it
  as `mwu_method`.
- **Defaults.** A default that `--help` marks "(default: a documented choice, not
  benchmarked)" was set by hand, not chosen by a benchmark table or a citation: if your
  results depend on it, say so in your Methods, or check it on your own data.
- **Benchmark tables.** Each table under `benchmarks/results/` has a `.run.json` beside it
  with the commit, parameters and library versions that produced it
  ([Benchmark data](#benchmark-data)).

## Tuning

The defaults suit typical fluorescence microscopy. Two settings are worth adjusting first:

**Threshold method** — `otsu` (default for 3D) works well for bright, high-contrast signal. `li` (default for 2D) is better suited to dim or diffuse signal such as endothelial monolayers.

```bash
fluorostats quant3d --input ./data/ --output ./results/ --threshold li
```

**Threshold scale** — scales the computed threshold by a multiplicative factor. Lower values capture more dim signal. The 3D default of 0.9 slightly favors sensitivity over specificity.

```bash
fluorostats quant3d --input ./data/ --output ./results/ --threshold-scale 0.8
```

A recommended workflow: run with defaults, review the overlays, then adjust if needed.

### Dense nuclei / spheroids

Nuclei packed in a spheroid or organoid touch, fade with depth and sit on uneven
background, so the defaults tend to merge or lose them. The `dense_nuclei` preset fills settings chosen
for them (consensus threshold, no smoothing, an 8 µm background radius, no opening, a
50 µm³ size limit and a 1 µm split); any option given as well wins:

```bash
fluorostats quant3d --input ./spheroids/ --output ./results/ --preset dense_nuclei --save-labels
# nuclei that still merge: seed the split from the signal (Blobs), about a nucleus radius / 1.7 in µm
fluorostats quant3d --input ./spheroids/ --output ./results_log/ --preset dense_nuclei \
  --split-seeds log --seed-sigma-um 3
# deep stacks that dim: correct the fading with depth, or add a local threshold
fluorostats quant3d --input ./spheroids/ --output ./results_deep/ --preset dense_nuclei \
  --attenuation-correction max --local-block-um 30
```

In the app, choose "Dense nuclei (spheroids)" in Preset, the first setting under the
analysis in Explore or Experiment; it fills the form and every setting stays editable
("Split from", "Correct for dimming with depth", "Local threshold" are among them). Check
the overlays, and with annotations score the saved labels with `fluorostats validate
--batch`. The files need a pixel size and z-step: on a file without one, the preset's µm
values count pixels, and the run's notes say so. How the values were chosen, the 2D
preset, the options and when not to use it: [docs/SEGMENTATION.md](docs/SEGMENTATION.md).

The app can also suggest the preset. When the stack open in Explore looks like many round
nuclei packed so close that the default settings join them into a few large objects, a
line under Preset says "Looks like dense nuclei. Try the Dense nuclei (spheroids)
preset.", with Apply (chooses the preset, as the menu does) and Dismiss (hides it for that
folder). Experiment shows the same line for the folder's first stack. It only suggests:
nothing is applied until you press Apply, and the defaults stay as they are. What triggers it:
[docs/SEGMENTATION.md](docs/SEGMENTATION.md#the-suggestion-in-the-app).

To place every nucleus in its spheroid (shells from core to rim, bands below the top) add
`--spheroid-geometry`, in the app "Spheroid shells and depth": see
[docs/spheroids.md](docs/spheroids.md). Every other segmentation option is described in
[docs/SEGMENTATION.md](docs/SEGMENTATION.md).

## Depth, domains and Live/Dead

These three analyses read a JSON manifest that names the groups, their stacks and (for depth and domains) their blanks. The interface writes the manifest for you; from the command line, see each section. Manifests are checked before any image is loaded, and every option is under [All CLI options](#all-cli-options).

### Depth-penetration profiling

How far a fluorescent probe (for example FITC-dextran) penetrates a material, per condition: mean intensity against depth, blank-subtracted and normalised to the surface, the area under it over each depth window, and a penetration constant λ. Many stacks grouped by condition, with matched blanks, run from one manifest:

```bash
fluorostats depth manifest.json      # or: from fluorostats.depth_batch import run
```

The JSON manifest lists the groups, stacks, blanks, and AUC windows (fully generic; nothing hardcoded). See [`fluorostats.depth_batch`](src/fluorostats/depth_batch.py) for the schema.

Blanks are checked before any stack is analysed: a blank that cannot be read, or that is
empty or all zero (no background to subtract), refuses the run, naming every such
condition. Only a blank's per-slice level is subtracted, so a blank imaged at another pixel
size (Y × X) than its stack (an extra field imaged larger, say) is used all the same; the run
warns, and `run_config.json` lists each such stack under `blank_size_differs`. A blank
shorter than its stack is held at its last slice's level below its end; the run warns,
and `run_config.json` lists each such stack under `blank_shorter_than_stacks`.

**Stacks that start above the sample or image a tilted surface.** Slice 0 is then not the surface, and normalising to it inflates the AUC. Set `"surface": "detect"` in the manifest to find the surface per lateral block and measure depth below the *local* surface ([from Python](docs/python-api.md#depth-profiles-probe-penetration)).

`auc_per_stack.csv` then records each stack's median surface depth and the fraction of columns whose surface lies at or above slice 0 (censored).

Opt-in, `"retention_depths_um": [96, 240]` (or the text `"96, 240"`; in the interface: "Signal left at depths") adds `retention_96um` and `retention_240um` to the end of `auc_per_stack.csv`: each stack's surface-normalised profile at that depth, the share of its surface signal left there (blank past the stack's depth; `retention_12p5um` for 12.5 µm). Off by default.

### Tracer-enriched domains

Regions brighter than the material around them in a tracer-soaked gel (for example dextran-enriched droplets in a hydrogel blend), where a global threshold fails: their number, size, shape, depth below the local surface and enrichment.

For many stacks grouped by condition, `fluorostats domains manifest.json` runs the whole pipeline (blank subtraction, surface detection, segmentation) and writes per-stack, per-domain and depth-partition tables, a group summary, contrasts between every pair of groups, QC overlays and 3D renders. See [`fluorostats.domains_batch`](src/fluorostats/domains_batch.py) for the schema.

### Live/Dead viability quantification

A manifest-driven run quantifies **Live/Dead viability** across many two-channel stacks grouped by condition (area/count consensus, regime detection, per-FOV density, 2D-vs-3D bias → tidy CSVs):

```bash
fluorostats viability manifest.json   # or: from fluorostats.viability_batch import run
```

With `"depth_profile": true` the run also writes viability against depth (`viability_depth_per_stack.csv`, one row per stack and z slice, and `viability_depth_group.csv`, group mean ± SEM per depth, both from `viability_depth_profile`); `"attenuation_correction": "max"` (or `"first"`, `"mean"`) scales every z slice to that reference with `attenuation_correct` before anything is measured, which changes every readout. Both are off by default. The `seg` block also takes `bg_radius_um` (a background radius in µm) and `local_block_um` (a local threshold), as `quant3d`'s `--bg-radius-um` and `--local-block-um` ([docs/SEGMENTATION.md](docs/SEGMENTATION.md)); both are off at 0. Two more opt-in switches add, and change, nothing else: `"shortcuts_2d": true` adds `live_frac_midplane` and `live_frac_brightest` to `viability_per_stack.csv` (the 3D live mask's middle slice and its brightest slice, `viability.shortcut_fractions`), the single-slice 2D shortcuts to set beside `live_frac_mip` and `live_frac_3d`, and viability (live / (live + dead)) as the 3D masks and each 2D reduction of them read it: `viability_3d`, `viability_mip`, `viability_midplane`, `viability_brightest` and `viability_mean_slices` (the mean of every slice's own viability; `viability.shortcut_viability`); `"figures": true` writes `figures/<group>_<label>_livedead.png` (each stack's live/dead projection, `projections.live_dead_mip`) and `figures/<measure>_box.png` (a box plot by condition of live coverage, live density, viability by area and the 3D live fraction). See [`fluorostats.viability_batch`](src/fluorostats/viability_batch.py) for the schema and columns.

## Supported formats

```bash
fluorostats formats   # check availability on the current system
```

| Format | Microscope | Install |
|--------|-----------|---------|
| `.tif` `.tiff` | Universal / OME-TIFF / ImageJ (a plain TIFF's resolution counts as its pixel size only in cm, mm or µm, never in inches) | included |
| `.lsm` `.stk` | Zeiss LSM / MetaMorph | included |
| `.png` `.jpg` `.bmp` | Exported snapshots | included |
| `.npy` | NumPy arrays | included |
| `.oib` `.oif` | Olympus FluoView | `pip install oiffile` (extra `olympus`) |
| `.czi` | Zeiss ZEN | `pip install czifile` (extra `zeiss`) |
| `.nd2` | Nikon NIS-Elements | `pip install nd2` (extra `nikon`) |
| `.lif` | Leica LAS X | `pip install readlif` (extra `leica`) |
| `*_CHF*.ome.tif` folder + `.gci` | Keyence BZ-X (per-slice z-stack export) | included |
| folder of `name_z00_ch00.tif` … planes | A stack saved plane by plane (LAS X, ZEN "export as TIFF") | included |

Olympus `.oir` and Imaris `.ims` files are refused with the export to make
(OME-TIFF from cellSens or FV31S, TIFF from Imaris): no installed reader opens them.

`quant2d` reads every format above except Keyence folders: a vendor file
(`.oib`, `.oif`, `.czi`, `.nd2`, `.lif`) must hold a single z plane, and a z-stack is
reported as a failed file (measure stacks with `quant3d`).

A file holding several images (an OME-TIFF's series, a LIF's images, a CZI's scenes, an
ND2's positions) is measured image by image, each a sample named by the name the file
gives it; `--condition-from filename` groups them by those names, and a `--conditions` or
manifest stack takes one with `"series": n` (counted from 0); a depth, domains or Live/Dead
manifest stack that names such a file without one is each of its images (one stack per image,
labelled `"<label> [<image>]"`, and said in the run's notes). A folder holding the planes of
several stacks (`Series001_z00_ch00.tif`, `Series002_z00_ch00.tif`, ...) is read the same way,
each stack an image of the folder. Plane files beside other images are refused, never measured
as separate samples.

Keyence BZ-X exports a z-stack as one OME-TIFF per slice (all channels inside each file) plus an `Image .gci` metadata archive. Load the whole stack — pixel size, z-step, and channel names read from the `.gci` — in one call:

```python
from fluorostats import keyence

arr, meta = keyence.load_keyence_stack("path/to/stack_folder")   # (C, Z, Y, X) + metadata
# arr[0], arr[1] = acquired channels; meta = {voxel_size_um, channels, ...}

# ...or just pass the folder to the generic loader — it auto-detects Keyence:
from fluorostats.io import load_volume
arr, meta = load_volume("path/to/stack_folder")   # (C, Z, Y, X); voxel_size_um, channel_names
```

Only the `*_CHF*` files and `.gci` are needed — the 8-bit `Overlay` / `Preview` exports are derivable. See [`examples/keyence_tube_analysis.py`](examples/keyence_tube_analysis.py) for an end-to-end cell-laden-tube analysis (nuclei density, wall band, coverage/lumen, GFP network) built on this reader.

## Python library

Every analysis is also a function of the `fluorostats` package:

```python
from fluorostats.io import load_auto
from fluorostats.preprocess import select_green_channel, denoise
from fluorostats.segment import binarize
from fluorostats.metrics_3d import volume_fraction

arr, meta = load_auto("my_sample.czi")
mask = binarize(denoise(select_green_channel(arr, meta["channel_names"])), method="otsu", threshold_scale=0.9)
print(f"Volume fraction: {volume_fraction(mask):.1%}")
```

[docs/python-api.md](docs/python-api.md) covers the rest: depth profiles, domains,
per-object measures, skeletons, viability, validation, statistics, power, figures and 3D
rendering.

## All CLI Options

`fluorostats --help` lists every command, and `fluorostats <command> --help` lists its
options and their defaults.

<details>
<summary>fluorostats quant3d</summary>

| Option | Default | Description |
|--------|---------|-------------|
| `--input` | required | Folder containing volume files |
| `--output` | required | Output folder for results |
| `--condition-from` | `parent` | Label source: `parent` folder, `grandparent`, or `filename` (replicates of one name together: `GelA_1`, `GelA_2` are `GelA`) |
| `--conditions` | none | A JSON file with a manifest's `groups` (each a `name`, its `stacks` as `[{"path": ...}]`, and optionally `control` and `color`) in place of `--condition-from`: only the files it names are measured, the plots follow its order and colours, and the groups are recorded under `resolved.groups` in `run_config.json`. `--label-images` then does not apply: a label image the groups name is measured |
| `--leave-out` | none | A file under `--input` not to measure as a sample, e.g. a blank (no-dye control); repeatable. It is named on the console and recorded under `blanks_left_out` in `run_config.json`; a file that is not one of those found under `--input` is a usage error |
| `--label-images` | `beside` | Which files named like a label image or mask (see below) are left out of the samples: `beside` leaves out only those with the image they label beside them, so a lone binary `X mask.tif` is measured; `all` leaves out every one; `none` leaves out none (all are measured). Those left out are named on the console and recorded under `label_images_left_out` in `run_config.json` |
| `--preset` | `none` | Fill the settings from a named preset; any option given as well wins. `dense_nuclei` (Dense nuclei (spheroids)): `--threshold consensus --threshold-scale 1 --sigma 0 --bg-radius-um 8 --opening none --attenuation-correction none --local-block-um 0 --min-size-um3 50 --split-min-distance-um 1 --split-seeds distance --split-flood intensity --split-core-fraction 0.3 --extent-local-otsu-um 3 --object-opening plane --z-trim 0.2 --noise-guard`, chosen on the CellTouch MaCS training and validation volumes (how, and when not to use it: [docs/SEGMENTATION.md](docs/SEGMENTATION.md#dense_nuclei-dense-nuclei-spheroids)). The run records it, and its Record and Methods name it and its values |
| `--channel` | auto | Force channel by index or name |
| `--threshold` | `otsu` | `otsu`, `li`, `isodata`, `triangle`, `yen`, `mean`, `auto` (picked from the histogram) or `consensus` (majority vote) |
| `--threshold-scale` | `0.9` | Scale threshold, > 0 (lower = more sensitive) |
| `--min-size` | `64` | Min object size in voxels (smaller objects are removed); counts voxels, not µm, so the run's notes say when it removed most of the signal at a low magnification |
| `--min-size-um3` | `0` | Min object volume in µm³, in place of `--min-size` (converted with the voxel size, rounded up; voxels on an uncalibrated stack; 0 = use `--min-size`) |
| `--sigma` | `1.0` | Gaussian blur sigma |
| `--bg-radius` | `0` | Background correction: a white top-hat's disk radius in pixels (0 = off) |
| `--bg-radius-um` | `0` | Background correction radius in µm, in place of `--bg-radius`: a white top-hat per slice, the radius converted with the pixel size on y and x (an ellipse when pixels are not square; pixels on an uncalibrated stack; 0 = off); changes the results |
| `--opening` | `ball` | Noise opening: `ball` (3D; erases structures thinner than 3 slices), `disk` (per slice) or `none` |
| `--attenuation-correction` | `none` | Correct the signal's fading with depth before thresholding: every z-slice's mean scaled to the brightest slice's (`max`), the first's (`first`) or the mean of all (`mean`), `preprocess.attenuation_correct`; changes the results |
| `--local-block-um` | `0` | Local threshold as well as the global one: a voxel is signal only if also above `skimage.filters.threshold_local` over a block about this many µm across (pixels on an uncalibrated stack; 0 = off); for uneven signal such as dense nuclei; changes the results |
| `--noise-guard/--no-noise-guard` | off | Guard against a threshold in the noise of a mostly empty field (`segment.noise_guarded`): when the threshold lies within half a pixel-noise level (from neighbouring pixels' differences) of the image's median and cuts the field into more pieces than objects of the size limit could fill it with, or within one level and into more than twice as many, it is raised in half noise levels to the first at which they could all be objects, and the run's notes say so; changes the results only then |
| `--channel-is-labels` | off | The measured channel is a label or class image (each object, or each class, numbered): every value above 0 is foreground, as given (above the lowest value when no pixel is 0), with no smoothing, background subtraction, threshold, opening or `--min-size`. Without it a channel of exactly two values is read as a mask, the higher value foreground, and anything else is thresholded, with a note when it looks like a label image; the run's notes say which; changes the results |
| `--downsample-xy` | `1` | Mean-pool each N × N block of pixels of every z-slice before measuring (a remainder at the edge is cropped): about N² times less memory and time for very large stacks (e.g. a full Keyence BZ-X field). `--sigma`, `--bg-radius` and `--min-size` then count pooled pixels, and the voxel size is N times larger in x and y; 1 = every pixel; changes the results |
| `--no-skeleton` | off | Skip skeleton analysis (faster); skeleton columns are left blank (cannot be combined with `--prune`) |
| `--prune/--no-prune` | off | Prune skeleton spurs shorter than `--min-branch-length` |
| `--min-branch-length` | `5.0` | Spur-pruning length in µm (with `--prune`) |
| `--count-objects` | off | Count the segmented objects (e.g. nuclei): adds `n_objects`, `object_density_per_mm3` and `median_eq_diameter_um` (equivalent-sphere) to `per_file.csv` and `per_condition.csv`, and writes `objects.csv` with every object's diameter, volume (`volume_um3`) and centre (`centroid_z_um`, `centroid_y_um`, `centroid_x_um`) |
| `--split-min-distance-um` | `0` | Split touching objects by a distance-transform watershed before counting: about the smallest object radius in µm (0 = no splitting); implies `--count-objects`; changes the counts |
| `--split-seeds` | `distance` | Where the split starts each object: `distance` (the distance-transform peaks above), `log` (Laplacian-of-Gaussian blob centres of the signal at `--seed-sigma-um`) or `hmax` (h-maxima of the signal at `--seed-h`), `objects.watershed_split`; `log` and `hmax` split dense nuclei whose outline has no neck and imply `--count-objects`; changes the counts |
| `--seed-sigma-um` | `3.0` | `log` seeds' scale, about a nucleus radius / 1.7 in 3D (pixels on an uncalibrated stack); not benchmarked |
| `--seed-h` | `0.1` | `hmax` seeds' height, a fraction of the 1-99th percentile signal range inside the mask; not benchmarked |
| `--split-flood` | `distance` | How the split's objects are drawn (`split_refine`): `distance` keeps them as split; `intensity` redraws them by a watershed of the negative signal from each object's core, so the cut between two nuclei follows the dark gap between them; every connected part of the (grown) mask no core reaches that touches the mask becomes its own object; implies `--count-objects`; changes the counts |
| `--split-core-fraction` | `0.3` | With `--split-flood intensity`: each object's core, where its watershed starts, is its voxels at least this fraction (0-1) of its greatest distance from its own edge; changes the counts |
| `--extent-local-otsu-um` | `0` | With `--split-flood intensity`: grow the mask, per object, by the voxels above the Otsu threshold of the object's bounding box widened by this many µm on each axis (pixels on an uncalibrated stack; 0 = off), so dim nucleus edges are kept; changes the counts |
| `--object-opening` | `none` | `plane`: open each object with the one-pixel in-plane cross (never across z), removing one-pixel spurs; implies `--count-objects`; changes the counts |
| `--z-trim` | `0` | Remove each object's z-slices whose area is under this fraction (0-1) of its largest slice's (the axial blur above and below a nucleus; 0 = off); implies `--count-objects`; changes the counts |
| `--save-labels` | off | Save each file's objects as a label image, `labels/<subfolder>/<name>.tif` (0 = background; the objects `--count-objects` counts, else the mask's connected objects; quant2d's at the image's size before auto-crop; 16-bit, or past 65,535 objects a 32-bit OME-TIFF; when the file records every axis's size, its pixel size and z-step are kept, as ImageJ reads them or, in an OME-TIFF, as each axis's `PhysicalSize`), to score them with `fluorostats validate --batch`; results do not change |
| `--object-spacing` | off | Adds `nn_mean_distance_um`, `nn_median_distance_um` and `clark_evans_r` (<1 clustered, 1 random, >1 regular; `objects.nearest_neighbor_stats`); implies `--count-objects` |
| `--object-homogeneity` | off | Adds `object_centroid_gini` and `object_centroid_cv`: how unevenly the objects' centres spread over an 8 × 8 grid of tiles (0 = even; `objects.centroid_homogeneity`); implies `--count-objects` |
| `--point-pattern` | off | Adds the classical point-pattern statistics of the objects' centres in the image plane (`point_patterns.pattern_statistics`): `morisita_index` and `quadrat_vmr` over an 8 × 8 grid, the gliding-box `lacunarity`, `ripley_l_minus_r_um` (Ripley's L(r) − r at r a tenth of the shorter side, no edge correction) and `clark_evans_field` (over the field's own area); implies `--count-objects` |
| `--radial-centre` | `off` | `image` (field centre) or `objects` (their centroid): adds `radial_mean_norm_radius`, `radial_r_max_um`, `radial_fraction_shell_1`…`_8` (inner to outer) and `angular_gini`, `angular_resultant_length`, `angular_dominant_deg` of the objects' (y, x) centres (`objects.radial_distribution`, `objects.angular_homogeneity`); implies `--count-objects` |
| `--exclude-border-objects` | off | Leave out objects touching any border, including the first and last slice (`objects.clear_border_labels`); implies `--count-objects`; changes the counts |
| `--associate-channel` | none | Channel index of a second structure, segmented with the same options: adds `assoc_median_distance_um`, `assoc_mean_distance_um`, `assoc_fraction_within_voxel` (`objects.object_mask_association`); implies `--count-objects` |
| `--spheroid-geometry` | off | Nuclei by shell (core to rim) and depth band in a spheroid outlined by a smoothed hull of the foreground: adds `spheroid_volume_um3`, `spheroid_eq_diameter_um`, `spheroid_core_density_per_mm3`, `spheroid_rim_density_per_mm3` to `per_file.csv`, each nucleus's volume, centroid, mean intensity, depth, rim and centre distances and shell to `objects.csv`, and writes `spheroid_profile.csv` (see [docs/spheroids.md](docs/spheroids.md)); µm only on a calibrated stack; implies `--count-objects` |
| `--texture` | off | Adds `texture_coherence` and `texture_orientation_deg` of the preprocessed channel's maximum projection (`texture.orientation_anisotropy`) and the mask's `mesh_size_um` (`texture.mesh_size`) |
| `--intensity-morphometry` | off | Adds `lateral_intensity_gini`, `lateral_intensity_cv` (`morphometry.lateral_homogeneity`), `depth_span_um` (`morphometry.depth_span`) and `depth_centroid_um`, `depth_p25_um`, `depth_p50_um`, `depth_p75_um` (`morphometry.depth_centroid`) of the preprocessed channel, no mask involved |
| `--tile-grid` | `5,5` | Tiles (`ROWS,COLUMNS`) the field is cut into for coverage uniformity (`coverage_tile_cv`, `coverage_morans_i`); changes those two columns |
| `--tile-reducer` | `mean` | Per-tile statistic of the coverage map: `mean` (coverage fraction) or `median`; changes those two columns |
| `--densities` | off | Zoom-safe densities over the imaged volume: adds `fov_volume_mm3`, `length_density_um_per_mm3`, `junction_density_per_mm3` and `branch_density_per_mm3` (`metrics_3d.normalise_skeleton_metrics`; NaN with `--no-skeleton`) to `per_file.csv` and `per_condition.csv`, after every other column |
| `--no-overlays` | off | Skip QC overlay images |
| `--no-plots` | off | Skip comparison plots |
| `--plot-order` | sorted | Conditions in the comparison plots, comma-separated, left to right; conditions not named follow, sorted. Plots only |
| `--plot-colors` | theme | Condition colours in the comparison plots, comma-separated `CONDITION=#RRGGBB`. Plots only |
| `--device` | `auto` | Where the heavy image steps run: `auto` (an NVIDIA GPU when one is set up, else the CPU), `cpu`, or `gpu` (refused without one); unset, the `FLUOROSTATS_DEVICE` environment variable chooses, else `auto`. A GPU run's numbers can differ from the CPU's in the last digits ([GPU acceleration](#gpu-acceleration)); the device is recorded in `run_config.json` |
| `--plot-percent` | off | Draw `volume_fraction`, `area_fraction` and `largest_component_fraction` as percentages (0–100, axis "(%)") in the comparison plots; the tables keep fractions |
| `--overwrite` | off | Allow an output folder that holds files this tool did not write |
| `--time-points` | `first` | A time-lapse file: `first` measures its first time point, `max` the maximum over its time points voxel by voxel, `each` each time point as a sample of its own (the tests then treat repeated measures of one sample as independent samples, and the run's notes say so). A choice other than `first` is recorded as `time_points` in `run_config.json`; changes the results |
| `--pixel-size-um` | unset | Pixel size (y and x, µm) for files that do not record one; a file that does keeps its own. Unset: 1 µm per pixel, said in the run's notes; recorded as `pixel_size_um` in `run_config.json` when given; changes the results |
| `--z-step-um` | unset | Z-step (µm) for stacks that do not record one; a stack that does keeps its own. Unset: 1 µm, said in the run's notes; recorded as `z_step_um` in `run_config.json` when given; changes the results |
| `--planes` | unset | What the planes of a file that does not name them (a TIFF of a few unlabelled planes) are: `z` (z-slices of one stack) or `channels` (channels of one image). Unset: z-slices, said in the run's notes; recorded as `planes` in `run_config.json` when given; changes the results |
| `--workers` | `auto` | Stacks analysed at once, each in its own process: a positive integer, or `auto` (the smallest of the CPU count, the number of stacks and a memory cap); `1` = one after another. Results do not depend on it; the count used is recorded in `run_config.json` as `workers`, and whether it was chosen automatically as `workers_auto`. Each worker's native thread pools (BLAS, OpenMP) are capped to its share of the cores (the CPU count divided by the workers), unless `OMP_NUM_THREADS`, `OPENBLAS_NUM_THREADS` or `MKL_NUM_THREADS` is set, which is then kept. A worker stopped from outside (killed, or out of memory) ends the run with `Error: a worker process was stopped from outside before it finished`: no table was written, though overlays or labels of finished stacks may exist; run it again, with fewer workers if it recurs |

The input folder is searched recursively. PNG, JPEG and BMP images in a folder that also
holds a raw stack (a microscope's previews or exported renders of it), and every file
inside an earlier output folder (one with a `run_config.json`), are left out and named
on the console; they are never measured as samples. Label images and masks are left out as
`--label-images` says. A label image is a TIFF or PNG whose name has the word `label(s)`,
`mask(s)`, `gt`, `truth`, `groundtruth` or `annotation(s)`, or the words `ground truth`,
`simple segmentation` or `object identities` (`image-labels_7.tif`, `cell_mask.png`),
unless its pixels read as an intensity image (a condition named "labels" is measured).
`beside` (the default) leaves one out only when the image it labels is beside it: in the
same folder, not named like a label image, with a name that shares the rest of the label
image's (`X 1 mask.tif` and `X 1.czi`), so a lone binary `X mask.tif` is measured as a
sample. `all` leaves out every label image, and `none` leaves out none. Files left out are
named on the console, and files named like a label image that are measured are named too.

The three `--plot-*` options change only the PNGs under `plots/`, never a table or a
test; the interface passes them so a run's own plots match its charts.

The options from `--object-spacing` on add columns after the others of `per_file.csv` and
`per_condition.csv` and change no other value, except `--exclude-border-objects`.

</details>

<details>
<summary>fluorostats quant2d</summary>

| Option | Default | Description |
|--------|---------|-------------|
| `--input` | required | Folder containing 2D images (single-plane vendor files included; z-stacks are refused) |
| `--output` | required | Output folder for results |
| `--condition-from` | `parent` | Label source: `parent` folder, `grandparent`, or `filename` (replicates of one name together: `GelA_1`, `GelA_2` are `GelA`) |
| `--conditions`, `--leave-out`, `--label-images` | none, none, `beside` | As quant3d's |
| `--preset` | `none` | As quant3d's. `dense_nuclei` in 2D: the 3D values, with `--min-size-um2 16.4` (the central cross-section of a sphere of 50 µm³) in place of the volume limit; the run's Methods say so |
| `--channel` | auto | Force channel by index or name |
| `--threshold` | `li` | Same choices as quant3d |
| `--threshold-scale` | `1.0` | Scale threshold, > 0 (lower = more sensitive) |
| `--min-size` | `64` | Min object size in pixels (smaller objects are removed); counts pixels, not µm, so the run's notes say when it removed most of the signal at a low magnification |
| `--min-size-um2` | `0` | Min object area in µm², in place of `--min-size` (converted with the pixel size, rounded up; pixels on an uncalibrated image; 0 = use `--min-size`) |
| `--sigma` | `1.0` | Gaussian blur sigma |
| `--bg-radius` | `0` | Background correction: a white top-hat's disk radius in pixels (0 = off); set it above the largest object's radius at this magnification |
| `--bg-radius-um` | `0` | As quant3d's, a radius in µm on y and x (pixels on an uncalibrated image; 0 = off) |
| `--opening` | `disk` | Salt-noise opening after thresholding: `disk` (radius 1 px) or `none` |
| `--auto-crop/--no-auto-crop` | on | Auto-crop microscope software borders |
| `--count-objects` | off | Count the segmented objects (e.g. nuclei): adds `n_objects`, `object_density_per_mm2` and `median_eq_diameter_um` (equivalent-circle) to `per_file.csv` and `per_condition.csv`, and writes `objects.csv` with every object's diameter, area (`area_um2`) and centre (`centroid_y_um`, `centroid_x_um`) |
| `--split-min-distance-um` | `0` | Split touching objects by a distance-transform watershed before counting: about the smallest object radius in µm (0 = no splitting); implies `--count-objects`; changes the counts |
| `--split-seeds`, `--seed-sigma-um`, `--seed-h` | `distance`, `3.0`, `0.1` | As quant3d's, but a blob scale of about a nucleus radius / 1.4 in 2D |
| `--split-flood`, `--split-core-fraction`, `--extent-local-otsu-um`, `--object-opening` | `distance`, `0.3`, `0`, `none` | As quant3d's, on the image plane (no `--z-trim`) |
| `--local-block-um` | `0` | As quant3d's (pixels on an uncalibrated image; 0 = off) |
| `--noise-guard/--no-noise-guard` | off | As quant3d's |
| `--channel-is-labels` | off | As quant3d's |
| `--save-labels` | off | Save each file's objects as a label image, `labels/<subfolder>/<name>.tif` (0 = background; the objects `--count-objects` counts, else the mask's connected objects; quant2d's at the image's size before auto-crop; 16-bit, or past 65,535 objects a 32-bit OME-TIFF; when the file records a pixel size, it is kept, as ImageJ reads it or, in an OME-TIFF, as `PhysicalSizeX` and `PhysicalSizeY`), to score them with `fluorostats validate --batch`; results do not change |
| `--object-shape` | off | Adds `elongation`, `orientation_deg`, `solidity`, `major_axis_um`, `minor_axis_um` per object to `objects.csv` (`objects.object_shape_metrics`), and `median_elongation`, `median_solidity`, `median_major_axis_um`, `median_minor_axis_um`, `object_orientation_order`, `object_mean_orientation_deg` (`texture.orientation_order`) to `per_file.csv`; implies `--count-objects` |
| `--object-spacing`, `--object-homogeneity`, `--point-pattern`, `--radial-centre`, `--exclude-border-objects`, `--associate-channel` | | As quant3d (the border is the image edge) |
| `--texture` | off | As quant3d, on the image itself |
| `--ring` | off | Each image is one tube cross-section, its mask the wall (`ring.ring_morphometry`): adds `ring_outer_area_um2`, `ring_lumen_area_um2`, `ring_wall_area_um2`, `ring_wall_coverage_fraction`, `ring_outer_diameter_um`, `ring_inner_diameter_um`, `ring_wall_thickness_mean_um`, `ring_wall_thickness_cv`, `ring_lumen_circularity`, `ring_concentricity`, `ring_lumen_present` (1/0) |
| `--tile-grid` | `5,5` | Tiles (`ROWS,COLUMNS`) the field is cut into for coverage uniformity (`coverage_tile_cv`, `coverage_morans_i`); changes those two columns |
| `--tile-reducer` | `mean` | Per-tile statistic of the coverage map: `mean` (coverage fraction) or `median`; changes those two columns |
| `--no-overlays` | off | Skip QC overlay images |
| `--no-plots` | off | Skip comparison plots |
| `--device` | `auto` | As quant3d |
| `--plot-order`, `--plot-colors`, `--plot-percent` | | As quant3d: the comparison plots only |
| `--overwrite` | off | Allow an output folder that holds files this tool did not write |
| `--time-points`, `--pixel-size-um`, `--z-step-um`, `--workers` | `first`, unset, unset, `auto` | As quant3d's |
| `--planes` | unset | As quant3d's, but unlabelled planes are read as channels of one image, which is what a 2D analysis measures; `z` (z-slices of one stack) is refused, so measure such a file with quant3d. Unset: channels, said in the run's notes |

As in quant3d, previews beside a raw stack and earlier outputs are left out, and the options from `--object-shape` on only add columns, except
`--exclude-border-objects`.

</details>

<details>
<summary>fluorostats depth / viability / formats</summary>

| Command | Description |
|---------|-------------|
| `fluorostats depth MANIFEST [--output DIR] [--overwrite]` | Depth-penetration batch run from a JSON manifest (schema in `fluorostats.depth_batch`) |
| `fluorostats domains MANIFEST [--output DIR] [--overwrite]` | Tracer-enriched domain batch run from a JSON manifest (schema in `fluorostats.domains_batch`) |
| `fluorostats viability MANIFEST [--output DIR] [--overwrite]` | Live/Dead batch run from a JSON manifest (schema in `fluorostats.viability_batch`) |
| `fluorostats formats` | List file formats and whether their readers are installed |

Manifests are checked before any image is loaded: an unknown field, a typo in a
channel index, a role, an AUC window or a file path is reported at once, all
problems together. The depth, viability and domains commands write their group
statistics to `contrasts.csv` (Mann-Whitney, Cliff's δ, BH q; one row per metric and
pair of groups, `group_a` and `group_b` naming the pair) and, last, `run_config.json`
with the fully resolved manifest. With more than two groups every pair is compared and
the BH family is the whole metric × pair grid (`correction` names it); two-group
tables are unchanged. Depth manifests take `"parametric": true` to also print
a Welch t-test and `fit_r2_threshold` (default `depth.FIT_R2_THRESHOLD`, 0.85) for the
λ fit; λ is reported only when it lies between the z-step and the imaged depth.
`contrasts.csv` flags windows a stack covers only partly (`n_partial`) and gives a
`reason` for any comparison that could not be tested.

`depth`, `domains` and `viability` take `--device auto|cpu|gpu` as quant3d does; unset, the
manifest's `device` field chooses, else the `FLUOROSTATS_DEVICE` environment variable, else
`auto`. They take `--time-points`, `--pixel-size-um`, `--z-step-um`, `--planes` and
`--workers` as quant3d does too; unset, the manifest's `time_points`, `pixel_size_um`,
`z_step_um` and `planes` fields stand for the first four. `--time-points each` is refused
with a manifest: give each stack the `time_point` it measures, counted from 0.

A depth, Live/Dead or domains manifest may carry `"sweep": {"setting": ..., "value": ...,
"parent": ...}`, which the interface writes on a run repeated at another value of one
setting (the setting, its value, and the output folder of the run it repeats); it changes
nothing the run computes and is copied into `run_config.json`.

Relative paths in a manifest (stack `path`, `background`, `output_dir` and its
default) are relative to the folder that holds the manifest, so a run gives the same
result from any working directory; `--output` is relative to the working directory.
A relative path that exists only relative to the working directory is an error
naming both locations (make it relative to the manifest's folder, or absolute).

A run refuses an output folder that holds files it did not write (pass `--overwrite`
to any command that writes a folder to replace them); files the tool wrote in an
earlier run are replaced and named.

`quant3d` also accepts Keyence BZ-X folders as volumes; an input folder with
nothing to measure exits with status 2.

</details>

<details>
<summary>fluorostats stats / power (statistics on a results table)</summary>

Both commands read any table with one row per replicate, a column naming each row's
group and numeric metric columns: `per_file.csv` from `quant2d`/`quant3d`, or
`domains_per_stack.csv`, `auc_per_stack.csv`, `viability_per_stack.csv` from the
manifest runs, or your own CSV of that shape.

```bash
# every pair of groups, Mann-Whitney U + Cliff's δ, BH-FDR across the grid
fluorostats stats results/domains_per_stack.csv --output stats/ --where role=primary

# within each day, then pooled across days; two-way on ranks; bootstrap intervals
fluorostats stats per_file.csv --output stats/ --analysis stratified --stratum day \
    --analysis srh --factor day --analysis bootstrap --seed 1

# how many replicates per group reach 80% power, correcting across the metrics
fluorostats power pilot/per_file.csv --output power/ --reference Control --fdr
```

Options of both commands:

| Option | Default | Description |
|--------|---------|-------------|
| `--output` | required | Output folder |
| `--group` | `group`, else `condition` | Column naming each row's group |
| `--metric` | every numeric column | Metric to analyse (repeatable); identifier columns (`file`, `condition`, `replicate`, `group`, `stack`, `role`) and the group, stratum and factor columns are left out |
| `--where COLUMN=VALUE` | all rows | Use only matching rows (repeatable), e.g. `role=primary` to leave out reference stacks |
| `--seed` | `0` | Seed of every bootstrap draw; the same seed gives the same numbers |
| `--overwrite` | off | Allow an output folder that holds files this tool did not write |

`fluorostats stats` also takes (`--analysis trend` with `--order`: see below):

| Option | Default | Description |
|--------|---------|-------------|
| `--analysis` | `pairs` | Repeatable; one or more of the analyses below |
| `--measure-where METRIC:COLUMN=VALUE` | off | Opt-in. Use only matching rows for METRIC alone (repeatable); every other measure keeps all its rows. For λ pass `lambda_um:lambda_fit_ok=1` (or `--where lambda_fit_ok=1`): without a filter, rejected fits' λ values are tested too |
| `--order` | none | The groups in order, for `trend`; a group that `--where` leaves with no row is left out of the order, with a message |
| `--stratum` | none | Column to stratify by, for `stratified` (repeatable) |
| `--factor` | none | Second factor column, for `srh` |
| `--n-boot` | `5000` | Bootstrap resamples per interval, for `bootstrap` |

| Analysis | Writes | What it computes |
|----------|--------|------------------|
| `pairs` | `pairwise.csv` | Two-sided Mann-Whitney U and Cliff's δ for every metric and pair of groups, BH-FDR across all of them |
| `welch` | `welch.csv` | Welch's t-test in the same layout; parametric, so only when you ask for it, and labelled so |
| `stratified` | `stratified.csv`, `stouffer.csv` | Mann-Whitney within each stratum, BH-FDR across strata, metrics and pairs; then each metric's per-stratum p-values pooled by Stouffer's Z (two-sided p-values carry no direction) |
| `srh` | `scheirer_ray_hare.csv` | Scheirer-Ray-Hare two-way ANOVA on ranks of the group and `--factor` columns (group, factor, interaction), BH-FDR across metrics and sources |
| `bootstrap` | `bootstrap_fold_change.csv`, `bootstrap_mean.csv` | 95% percentile-bootstrap intervals of median(group_b) / median(group_a) per pair, and of each group's mean |

The two-group tables have one row per comparison: `metric`, `group_a`, `group_b`,
`n_a`, `n_b`, `statistic` (U, or t for Welch), `p`, `q`, `cliffs_delta` (positive
when `group_a` tends to be larger), `test`, `correction` and a `reason` when a pair
could not be tested (e.g. `n<2`). Pairs follow the order in which groups first
appear in the table.

- `stats --analysis trend` writes `trend.csv`: Spearman's ρ between each value and its
  group's place in `--order`, and the Jonckheere-Terpstra test (two-sided, normal
  approximation with ties), each Benjamini–Hochberg corrected across the metrics; and
  `trend_means.csv`, each group's mean and SEM by position.

`fluorostats power` resamples the pilot table to simulate experiments of each
planned size and counts how often a two-sided Mann-Whitney test reaches `--alpha`.
It also takes:

| Option | Default | Description |
|--------|---------|-------------|
| `--reference` | first group of a two-group table | Group compared with each other group (needed with more than two groups) |
| `--ns` | `4,6,8,10,12,15,20` | Replicates per group to simulate |
| `--alpha` | `0.05` | Level a simulated test must reach |
| `--fdr` | off | Correct across the metrics (BH-FDR) in every simulated experiment |
| `--target` | `0.8` | Power the summary asks for |
| `--n-boot` | `1000` | Simulated experiments per group size |

It writes `power_curve.csv` (`group_a` = the reference, `group_b`, `metric`, `n`,
`power`, `alpha`, `correction`, `n_boot`, `seed`, `test`), `power_summary.csv`
(per comparison and metric: pilot sizes `n_pilot_a`/`n_pilot_b`, `target_power`,
`n_required`, the smallest simulated n that reaches it, empty when none does,
`power_at_n_required`, `max_n`, `power_at_max_n`) and `power_curve.png`.

Both print one line per result as they go and finish with `run_config.json`
(options, the groups and metrics used, and the table read). A metric a pilot group
measured fewer than twice, a group column with fewer than two groups and a metric
that is not numeric are refused before anything is written.

</details>

<details>
<summary>fluorostats figure / project / render</summary>

Three commands draw publication figures without writing any code. Each writes every
figure as PNG, PDF and SVG in one figure style (`--style house` or `compact`, with
`--font-scale` to enlarge the text), prints a `Wrote <file>` line per file and
finishes with `run_config.json`. Each refuses an output folder next to its input or
holding files it did not write (`--overwrite` replaces them); a rerun into the same
folder replaces the earlier figures. `fluorostats <command> --help` lists every
option and its default.

**`fluorostats figure KIND TABLE.csv --output DIR`** draws a results table:

| KIND | Draws | Main options | Files |
|------|-------|--------------|-------|
| `strip` | Every replicate of a metric by group, with the median | `--metric` (repeatable), `--group`, `--order` | `strip_<metric>.*` |
| `box` | Box plot of a metric by group, every replicate shown | as `strip` | `box_<metric>.*` |
| `modality` | Metrics (columns) by staining modality (rows), strips by group | as `strip`, plus `--modality` | `modality.*` |
| `heatmap` | Effect sizes as a metric x stratum grid, significant cells starred (e.g. a `contrasts.csv`) | `--rows`, `--columns`, `--value`, `--sig` | `heatmap.*` |
| `forest` | Estimates with confidence intervals, log axis unless `--linear` | `--label`, `--value`, `--low`, `--high`, `--reference` | `forest.*` |
| `lollipop` | The same estimates as dots, with whiskers when both bounds are columns | `--label`, `--value`, `--low`, `--high` | `lollipop.*` |

`--order "GelMA,Hybrid"` draws only those groups, in that order; each group keeps
the same colour in every figure (`pubfig.group_colors`). `--title`, `--width` and
`--height` (inches) apply to every kind. `--where COLUMN=VALUE` (repeatable;
`COLUMN!=VALUE` keeps the rows that differ) draws only the matching rows, as in
`stats`, e.g. `--where role=primary` to leave out extra fields. For `strip`, `box` and
`modality`, `--percent` draws the metric ×100 (for fractions); `strip` takes `--center
mean` for a mean bar in place of the median, and `strip` and `box` take `--xlabel` and
`--ylabel` axis titles. A column the table lacks, or an option the
kind does not use, is refused with the table's column names.

**`fluorostats project STACK --output DIR`** draws maximum-intensity projections of
one stack, without measuring it. `--panel` picks the panels (default: all):
`mip` (grey MIP; `--overlay` outlines the mask quant3d would measure), `livedead`
(green `--channel` plus magenta `--dead-channel`; drawn only when a dead channel is
given), `grid` (every channel side by side), `depth` (colour codes the depth of the
signal) and `layers` (top vs bottom of the stack, cut at `--split`). `--clip LOW
HIGH` (intensity percentiles) and `--gamma` set the display. A `--scalebar` in µm is
drawn when the file records its pixel size. Files: `<panel>.*`.

**`fluorostats render STACK --output DIR`** thresholds one channel exactly as
`quant3d` does (the same `--channel`, `--threshold`, `--threshold-scale`,
`--min-size`, `--sigma`, `--bg-radius` and `--opening`) and draws it in 3D on the
stack's micrometre grid: `--draw isosurface` (default) and/or `--draw voxels`, with
`--theme light|dark`, `--color`, `--smooth`, `--shade/--flat`, `--downsample Z Y X`,
`--elev`, `--azim`, `--scalebar` and `--title`. `--mesh obj` or `--mesh stl` also
exports the surface in µm for Blender, MeshLab, ParaView or a 3D-printing slicer.
Files: `isosurface.*`, `voxels.*`, `isosurface.obj|stl`.

</details>

<details>
<summary>fluorostats validate / agreement / join</summary>

- `agreement` writes `agreement.csv`: Bland-Altman bias and 95% limits of agreement
  (differences are `--a` minus `--b`), Lin's concordance correlation coefficient and
  ICC(A,1), each with its 95% confidence interval, plus Pearson, Spearman and n, for every
  row together and, with `--by`, within each value; `agreement_points.csv` (each sample's
  mean and difference) and the Bland-Altman plot. The intervals: bias ± t·s/√n; each limit
  ± t·s·√(3/n) (Bland & Altman 1999); the CCC by Fisher's z with Lin's standard error; the
  ICC by McGraw & Wong's F interval.
  Opt-in: `--also COLUMN` (repeatable) compares further methods with `--b` the same way
  (their rows follow the first method's in `agreement.csv`) and writes
  `agreement_ranking.csv`, every method ranked by mean absolute error against `--b` with
  its mean bias, residual SD, the two-sided one-sample t-test p of zero bias, the
  Bonferroni level 0.05 / methods and `unbiased` (p above it), Lin's CCC and Spearman's ρ;
  `--ratio` writes `agreement_ratio.csv`, Bland-Altman on the log scale for a
  proportional offset: the geometric mean ratio a/b with its 95% interval and the 95%
  limits of agreement of the ratio (samples with a value not above 0 are left out and
  counted).
- `join` writes `joined.csv`: the rows of the first table that match a row of the second
  on every `--on` column (compared as text), with the second table's columns added; a
  column both have is suffixed with the second file's name (`count` from `manual.csv`
  becomes `count_manual`). Unmatched rows are left out and counted; a key repeated in the
  second table is refused.
- `validate` writes `validation.csv` (foreground Dice; instance F1, precision, recall and
  mean matched IoU at `--iou`; mean average precision over IoU 0.5–0.9; object counts) and
  `validation_ap.csv` (average precision at each IoU). A binary mask has its connected
  objects numbered. With `--batch` (opt-in), PRED and TRUTH are folders: every label image
  of PRED (a folder, or a `quant2d`/`quant3d` run saved with `--save-labels`, whose
  `labels/` are read) is scored against the TRUTH image of the same name (without its
  extension and a trailing `_labels`, `_label`, `_mask`, `_masks`, `_gt` or `_truth`) in
  the same sub-folder of TRUTH (`crowded/img_1.tif` with `truth/crowded/img_1_mask.tif`),
  else the only TRUTH image of that name, so condition folders may reuse names. Both tables then have a row per image and a `condition` column (the sub-folder of
  PRED, or its own name; for a run's images saved straight into `labels/`, the condition
  its `per_file.csv` gives them), and `validation_summary.csv` gives each score's mean with its
  95% percentile-bootstrap interval (5,000 resamples, seed 0) over every image (`all`)
  and per condition. Unmatched images are left out and named. A truth that reads as an
  intensity image is refused. `--pair-by stem` (opt-in) pairs by the part of the names an
  image and its truth share, without words such as `image`, `final`, `labels`, `mask` or
  `gt` (`image-final_7` with `image-labels_7`), within the same sub-folder, then the rest
  by their order in the folder when as many are left on each side; only TRUTH's label
  images (by name or content) are truths, so TRUTH may be the data folder itself. `--against FOLDER` scores
  a second segmentation of the same images too (`validation_against.csv`) and writes
  `validation_paired.csv`: each score's paired mean difference (PRED minus FOLDER) with
  its bootstrap interval and the Wilcoxon signed-rank p. `--strict-f1` (opt-in, with or
  without `--batch`) adds `f1_iou50_90`, the strict mean F1: the F1 at each IoU from 0.5 to
  0.9 in steps of 0.05, averaged (objects matched once, at IoU 0.5), as a column of
  `validation.csv` and a measure of the summary and paired tables; nothing else changes.

</details>

<details>
<summary>fluorostats gui</summary>

| Option | What it does |
|---|---|
| `--root FOLDER` | A folder the interface may open files from. Repeat it for several folders. Default: your home folder |
| `--port N` | The port to listen on. Default: any free port |
| `--no-browser` | Print the address instead of opening a browser |
| `--workdir FOLDER` | Where runs keep their logs and default outputs. Default: `~/.fluorostats/gui` |
| `--max-jobs N` | Analyses that run at once; the others wait in the queue. Default: 1 |
| `--previews N` | Live previews kept in memory for their overlays and 3D views. Default: 4 |

See [docs/GUI.md](docs/GUI.md#running-it-from-python).

</details>

## Development

```bash
pip install -e ".[dev]"
pytest --cov=fluorostats
ruff check src tests benchmarks examples scripts gui/scripts desktop/scripts desktop/sidecar
ruff format --check src tests scripts
mypy                              # configured in pyproject.toml
```

CI runs the same checks on Python 3.11-3.13, plus the test suite with every dependency
at its declared minimum version.

The file readers also have an optional regression suite on real vendor sample files
(`tests/test_io_real_files.py`). It runs when `FLUOROSTATS_VENDOR_DATA` points to a folder
holding these public files (any layout; check each source's licence before reusing them):
[Spleenx20.oib](https://zenodo.org/records/4598136),
[partB_OSN_9_Apple.oib](https://zenodo.org/records/4563053),
`h1-rc-1.oib` from the [RICS dataset](https://zenodo.org/records/11075037),
[PR2729_frameOrderCombinedScanTypes.lif](https://downloads.openmicroscopy.org/images/Leica-LIF/michael/),
`ND2_dims_rgb_t3p2c2z3x64y64.nd2`, `s_3_t_1_c_3_z_5.czi` and `s_3_t_1_c_3_z_5.ome.tiff` from the
[AICS test resources](https://aics-modeling-packages-test-resources.s3.us-west-2.amazonaws.com/aicsimageio/test_resources/resources/),
and `confocal-series.tif` from the [ImageJ samples](https://imagej.net/images/confocal-series.zip).
It needs the reader extras: `pip install -e ".[all]"`.

## Citing

If you use FluoroStats in published work, please cite the archived software:

> Siegelmann, R. *fluorostats: deterministic, CPU-only quantification of
> fluorescence microscopy*. Zenodo.
> doi:[10.5281/zenodo.22942364](https://doi.org/10.5281/zenodo.22942364)

That is the all-versions (concept) DOI: it always resolves to the newest release. Each
release also has its own version DOI, listed on the Zenodo record; cite that to pin the
exact version you used (the version is in every run's `run_config.json` and in the app's
Settings). Earlier version DOIs: v0.8.0
[10.5281/zenodo.22942365](https://doi.org/10.5281/zenodo.22942365), v0.8.1
[10.5281/zenodo.22945043](https://doi.org/10.5281/zenodo.22945043), v0.8.2
[10.5281/zenodo.22947222](https://doi.org/10.5281/zenodo.22947222), v0.9.0
[10.5281/zenodo.23422528](https://doi.org/10.5281/zenodo.23422528), v0.9.1
[10.5281/zenodo.23461861](https://doi.org/10.5281/zenodo.23461861).

Machine-readable metadata is in [`CITATION.cff`](CITATION.cff) (GitHub's "Cite this
repository" button reads it) and [`.zenodo.json`](.zenodo.json).

## Benchmark data

The derived metric tables behind the benchmark figures are in
[`benchmarks/results/`](benchmarks/results), each with a `.run.json` record of the commit
and parameters that produced it. Figures 3, 5, S1, S3, S4 and S5 regenerate from them
alone, and so does Figure 6 except panel (c), whose two micrographs render two of the
Figure 6 stacks (below); Figures 2, 4 and S2 also read the public datasets below.
[benchmarks/VALIDATION.md](benchmarks/VALIDATION.md) records the published reference values
of the tools compared against.

The benchmark tables were made with v0.11.0 (Python 3.13, NumPy 2.5, SciPy 1.18, scikit-image 0.26;
each table's `.run.json` records its commit, parameters and library versions), the Figure 6
tables included. Two things come
from earlier runs instead, and their records say so: the network inference of StarDist, Cellpose
and Omnipose (run once on a cluster; the tables score its stored predictions with v0.11.0), and
the VesselExpress tables (7 of the 9 volumes are not on disk). They are from the v0.9 releases (tag `v0.9.1`, DOI
[10.5281/zenodo.23461861](https://doi.org/10.5281/zenodo.23461861)), whose own
`requirements.lock` reproduces them.

The public datasets behind the benchmark figures. Download each into the folder that
`FLUOROSTATS_DATA` points to (default `data/downloads` under the repository root),
keeping the sub-folder names the producers in `benchmarks/producers/` expect:
`BBBC039/`, `BBBC024/`, `BBBC024_c25/`, `BBBC024_c50/`, `BBBC024_c75/`,
`dsb2018/test/`, `CTC/<dataset>/`, `REAVER/`, `sproutangio/`, `viability/`,
`kerkhoff_lda/synthetic/`, `vesselexpress/`.

| Dataset | Figure | Licence | Size | Source |
|---|---|---|---|---|
| **BBBC039** (U2OS Hoechst nuclei, instance GT) | Fig 2 — 2D nuclei count / segmentation; Fig S2 — runtime | CC0 | 78 + 3 MB | https://data.broadinstitute.org/bbbc/BBBC039/images.zip · /masks.zip |
| **BBBC024** (3D synthetic HL60, 20 nuclei/img; also the `BBBC024_c25/_c50/_c75` clustering sets) | Fig 2 — crowding series (c00–c75) and separated/crowded fields; Fig S2 — determinism / runtime; Fig S3 — noise robustness | CC BY 3.0 | — | https://bbbc.broadinstitute.org/BBBC024 |
| **DSB2018** (StarDist's curated fluorescence-nuclei subset of the 2018 Data Science Bowl, BBBC038) | Fig S4 — cross-dataset generalisation (2D) | CC0 | — | `dsb2018.zip` from https://github.com/stardist/stardist/releases/download/0.1.0/dsb2018.zip; unpack so that `$FLUOROSTATS_DATA/dsb2018/test/images` and `.../test/masks` exist (original data: https://bbbc.broadinstitute.org/BBBC038) |
| **CTC Fluo-C3DH-A549**, **Fluo-N3DH-CHO** | Fig S4 — cross-dataset generalisation (3D) | CTC terms | 244 / 98 MB | http://celltrackingchallenge.net/3d-datasets/ |
| **REAVER Vascular Networks** (36 imgs, manual GT) | Fig 3 — 2D vascular network vs REAVER | CC-BY-4.0 | 63 MB | https://zenodo.org/records/3340165 |
| **VesselExpress Figure 2C–E volumes** (9 light-sheet volumes, `Raw/` + the software's `Binary/` segmentation) | Fig 3 — fluorostats vs VesselExpress volume fraction (`b_ve_metrics.csv`; `ve_crops.npz` needs only the two `VEA_0.25mm^3` `210426_592-1-lep*` volumes) | CC-BY-4.0 | ~250 MB per volume | `VesselExpress_Data.zip` from https://zenodo.org/records/6025935; unpack `Figure2C_E/*/Raw` and `Figure2C_E/*/Binary` into `$FLUOROSTATS_DATA/vesselexpress` |
| **SproutAngio** (fibrin bead assay, VEGF-A dose–response, 53 files) | Fig 5(c) — VEGF-dose statistics (`b_vascular_sproutangio_multi.csv`, `b_vascular_sproutangio_stats.csv`) | CC-BY-4.0 | — | https://zenodo.org/records/7240927 |
| **S-BIAD2130** (bioprinted tumouroids, Calcein-AM + EthD-1 Live/Dead z-stacks) | Fig 4 — depth-resolved viability | CC0 | ~3 GB (record) | https://www.ebi.ac.uk/biostudies/BioImages/studies/S-BIAD2130; only `zccs1035_Day14_LiveDead.tif` is needed, saved as `$FLUOROSTATS_DATA/viability/zccs1035_Day14_LiveDead.tif` |
| **Kerkhoff Live/Dead synthetic set** ("Simulated Cells", exact ground-truth viability; published with the Kerkhoff Fiji Live/Dead macro, which is run here headless on the 65 images in ImageJ 1.54p with its own default parameters by `benchmarks/cluster/kerkhoff_macro_headless.py`; its output goes in `kerkhoff_lda/macro_output/` and its per-image viability is the `kerkhoff_macro` column of `b_viability_external.csv`) | Fig 4 — CCC vs ground truth of the fluorostats viability modes and of the macro; Fig S2 — runtime | open | — | https://zenodo.org/records/10395753 |
| **Synthetic phantoms** (analytic solids/tubes) | Fig 3(c) — 3D vascular phantom; Fig 5 / Fig S1 — topology, volume fraction, correctness | generated (this repo) | — | regenerated by the synthetic producers `b1_topology_phantoms.py`, `b_skeleton_tree.py`, `b_vascular_phantom_3d.py`, `b_homogeneity_multi.py` (and `b_homogeneity_examples.py`); no download. The validation checks (statistics, agreement, instance metrics, volume fraction, skeleton, connectivity, power) are the synthetic, seeded producers `validate_stats.py`, `b_stratified_stats.py`, `b_agreement_validation.py`, `b_validate_ap.py`, `b_volfrac_validation.py`, `b1_skeleton_phantoms.py`, `b_connectivity_discrimination.py`, `validate_power.py` |

The application confocal data behind the `fig6_*` tables (FITC-dextran penetration
time-course; HUVEC/GelMA Live/Dead series) is archived with its analysis parameters,
output tables and segmentation masks at
doi:[10.5281/zenodo.25391263](https://doi.org/10.5281/zenodo.25391263). The derived
per-stack tables are also bundled as `benchmarks/results/fig6_*.csv`. Figure 6 takes the
hydrogel as the unit (six per time point): each point is a hydrogel, and every mean, SEM
and test is over hydrogels, from the `fig6_*_per_hydrogel` summaries. Two regions of one
72 h hydrogel are averaged, and the second regions of one 4 h and one day-1 hydrogel,
whose hydrogel is not recorded, are set aside
([`fig6_units.py`](https://github.com/rsiegemit/fluorostats/blob/main/benchmarks/producers/fig6_units.py)).
`benchmarks/fig6_applications.py --per-stack` draws the supplementary per-stack version.

The count of hydrogels behind a row is named differently in each per-hydrogel table, and
the names stay as they are, so that scripts reading these tables keep working: `n_hydrogels` in
`fig6_depth_group_summary_per_hydrogel.csv` (the group's hydrogels, kept only at the
depths every one of them reaches), `n` in `fig6_viability_group_summary_per_hydrogel.csv`
(the hydrogels with a value for that metric) and `n_ok` in
`fig6_depth_lambda_timecourse_per_hydrogel.csv` (the hydrogels whose λ fit passed).

## License

MIT
