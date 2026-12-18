# The FluoroStats interface

FluoroStats has a point-and-click interface for the same analyses as the command line. It
comes in two forms:

- **The desktop app** for macOS and Windows: the interface in its own window, with its own
  copy of the analysis engine, so it needs no Python. Install it as the
  [README](../README.md#desktop-app) shows.
- **`fluorostats gui`**: the same interface in your web browser, served from a Python
  install on your own computer ([below](#running-it-from-python)).

The interface has no analysis code of its own. Previews call the same library functions as
the command line, and runs use the same command-line drivers, so a run gives the same
numbers as the command it names and writes the same `run_config.json`.

- [The workflow](#the-workflow)
- [Open your data](#open-your-data)
- [Explore a stack](#explore-a-stack)
- [Set up and run an experiment](#set-up-and-run-an-experiment)
- [Read the results](#read-the-results)
- [Repeat at other values](#repeat-at-other-values)
- [Score against ground truth](#score-against-ground-truth)
- [Settings](#settings)
- [Running it from Python](#running-it-from-python)
- [The desktop app](#the-desktop-app)

## The workflow

The top bar has three workspaces: **Explore**, **Experiment** and **Results** (G E, G X,
G R; ⌘1 to ⌘3 in the desktop app's menu).

1. **Open** a dataset folder: one sub-folder per condition, or one folder of stacks named
   by condition (`A_1`, `A_2`, `B_1`).
2. **Explore** one stack: look through it, choose an analysis, and tune its settings while
   the preview on the stack follows each change.
3. **Experiment**: turn the folder into conditions, give each its blank, and run the
   analysis on every stack.
4. **Results**: tables, statistics, charts and figures, with a record of the settings and
   version and a Methods paragraph for your paper.

Help › FluoroStats Help (⌘?) gives the same overview inside the app and works offline.
The search button in the top bar (⌘K, "Search actions, stacks and runs") finds a stack, a
run or a command.

## Open your data

With no stack open, Explore shows **Datasets**: **Open a folder…**, your **Recent**
folders, their **Stacks**, and the recent **Runs** (click one to open it in Results).

- In the desktop app, **Open a folder…** (File › Open Folder…, ⌘O) uses the system's
  folder chooser; File › Open Stack… opens one stack. A folder or stack dropped on the
  window or on the Dock icon opens too.
- In the browser, the **Library** sheet on the left lists the folders the interface may
  read (`--root`); choose a dataset folder, then a stack in it.

## Explore a stack

**Views.** **Slice**, **Side views** and **3D** (keys Q, W, E). "Channels, colours and
contrast" sets each channel's colour, **Contrast** (Auto, Reset) and **Gamma**, and offers
"Colour-blind safe (cyan + yellow)". The ⋯ menu ("More view actions") has the single
planes ("Slice (XY)", "Side view along X (XZ)", "Side view along Y (YZ)"), "Maximum
projection", zoom, "Save view as PNG" and the actions below.

**Analysis.** The analysis picker (**Change**) offers:

| Analysis in the interface | Command |
|---|---|
| 3D network and coverage | `quant3d` |
| 2D coverage | `quant2d` |
| Dye penetration with depth | `depth` |
| Bright regions in a material | `domains` |
| Live/Dead viability | `viability` |

An analysis that does not fit the open stack is greyed, with the reason; some run only
as an experiment.

**Settings.** The settings are the command-line options and manifest fields, with the same
defaults. Moving the pointer over a setting, or moving to it with the keyboard, shows its
help at the foot of the panel. Settings in µm are shown in px (µm² as px², µm³ as voxels)
when no stack has a pixel size and none is given, as the run will apply them.

**Preset.** The first setting is **Preset**: **None** or **Dense nuclei (spheroids)**.
Choosing the preset fills the settings below it, and every setting stays editable; "About
this preset" says where its values were chosen. When the open stack looks like many round
nuclei packed so close that the default settings join them, a line under Preset says
"Looks like dense nuclei. Try the Dense nuclei (spheroids) preset." with **Apply** and
**Dismiss**. Nothing is applied until you press Apply. What triggers it:
[SEGMENTATION.md](SEGMENTATION.md#the-suggestion-in-the-app).

**The preview.** Every analysis previews live on the open stack. The 3D and 2D previews
give their numbers beside the image and say when the size limit removed most of what the
threshold found. The **Outlines** switch draws what the analysis found. With
**Outlines show** set to **Objects**, a 3D or 2D preview that counts objects draws each
object in its own colour on the slice, the side views and in 3D: the colours are
colour-blind safe, touching objects never share one, and every object is outlined. The line
under the image names the object under the pointer, with its volume (area), diameter and
centre. **Found** goes back to one colour. These are the preview's own objects, cut by the
code a run uses.

**From the ⋯ menu:**

- **Save object labels…** saves the preview's objects as a label image (16-bit TIFF, or
  32-bit past 65,535 objects, with the stack's voxel size when it has one), as
  `--save-labels` writes it.
- **Export panels…** and **3D render…** run `fluorostats project` and `render` on the open
  stack. A render starts from the 3D view's camera.
- **Score against a ground truth…** scores the open stack, a label image, against a
  ground-truth label image (`fluorostats validate`).
- **Compare with …** shows another stack beside this one.

## Set up and run an experiment

**Conditions.** **Fill from a folder** makes one condition per sub-folder of the dataset,
or one per name for stacks named by condition; a sample sheet in the folder can fill it
too. Other ways to fill are offered beside it ("Fill by the file names instead",
"Make each sub-folder a condition instead"), and the setting **Condition comes from**
(Folder the file is in / Folder above that / File name) matches `--condition-from`.
**Start empty** builds the conditions by hand. A condition's stacks can be left out
(Delete) or renamed (F2).

**Blanks.** Each condition has a **Blank** row for its no-dye control, subtracted from
its stacks in the depth and domains analyses. Before a run whose files look like blanks
(by name), the interface asks whether to **Use as a blank** or **Keep as a sample**.

**Settings.** The settings tuned in Explore carry over, preset included, and can be
changed here. Opt-in measures are in groups such as "Object measures" (where **Spheroid
shells and depth**, `--spheroid-geometry`, is).

**Run.** Give the run a **Run name**, choose **Save in** (FluoroStats runs, or a folder
of your own), then **Run the experiment** (⌘R). Before it starts, the interface asks about
anything that would change what is counted: stacks with other channels, files named like
label images, missing pixel sizes or z-steps, duplicate stacks, and folders that would be
pooled into one condition. The running view shows each stack as it is measured and the
progress of long steps. **Stop the run** stops the run's own processes. A folder run that
skipped files ends as failed but keeps what it measured: **Show the results it wrote**
opens them.

Two settings differ from the command line's defaults: a Live/Dead run from the interface
draws its figures (`figures`, off in a manifest), and a depth run integrates the AUC over
0–100 µm, 0–200 µm and the full depth unless you type other ranges (for example
`0-100, 0-384, full`).

## Read the results

A run has four tabs, **Summary**, **Tables**, **Figures** and **Record**, and a fifth,
**Sweep**, when it was repeated at other values.

**Summary.** The main measures per condition and the comparisons between conditions:
each sample's value, each condition's mean ± SD or ± SEM (as the run's condition table
states it), and Cliff's δ of every test on −1 to +1, with its size zones shaded and
q < 0.05 drawn as a diamond. Runs that count objects chart their number, density and
typical diameter, and every measure of every object (with object shape, the direction as a
rose). A run with "Spheroid shells and depth" adds "Nuclei from core to rim"
([spheroids.md](spheroids.md)). Charts are computed from the run's own tables, never
re-analysed. Every chart saves as SVG or PNG, and **Show data** opens its numbers as a
table.

**Tables.** Every table the run wrote (`per_file.csv`, `per_condition.csv`,
`objects.csv` as **Per object**, the statistics), sortable. Its **Analyse** menu runs a
command on the table:

| In the Analyse menu | Command |
|---|---|
| Compare conditions… | `fluorostats stats` |
| Test a trend… | `fluorostats stats --analysis trend` |
| Plan sample size… | `fluorostats power` |
| Make a figure… | `fluorostats figure` |
| Agree with another measure… | `fluorostats agreement` |
| Add another table's columns… | `fluorostats join` |
| Chart this table | a chart of any table (choose what goes across, the values and the colouring) |

Each of these is a run of its own, with its own Record.

**Figures.** The figures the run drew (the comparison plots, QC overlays, and per-analysis
figures).

**Record.** The settings the run used, the files it read, the software version and where
it computed (CPU, or the GPU's name with its CuPy and cuCIM versions), with the notes the
run made. The **Methods paragraph** describes the analysis in words for a methods section;
**Copy** puts it on the clipboard.

**Export** (at the foot of the run, ⌘E) saves any file, or everything as one .zip (every
table, figure and the record), and copies the output folder's path.

## Repeat at other values

**Repeat at other values…** (at the foot of a finished run, or from its Record) runs the
experiment again at other values of one setting: a number, a choice such as the threshold
method, or the preset. Each repeat is the same command with that one setting changed, on
the same conditions and stacks. A repeat at another preset, or at None, sets what that
preset fills.

The **Sweep** tab charts each main measure's mean per condition against the setting, lists
the numbers, and says whether the conclusion (the highest condition, and the trend along
an ordered series) holds at every value. A measure that some values did not make is
compared among the values that made it, and the tab says which did not. Means are drawn
± SD when every one has fewer than 10 samples, else ± SEM, and the legend says which.

## Score against ground truth

A run that split touching objects (the Dense nuclei preset does) offers **Score against
ground truth…** above its tabs. It scores the run's saved label images ("Save the objects
as label images", `--save-labels`) against a folder of true labels, optionally paired
against a second segmentation, as `fluorostats validate --batch` does. Truths named apart
from their images (`image-labels_7` for `image-final_7`) pair with "Pair each image with
its truth". If the run saved no label images, it says so; for a run this app made, it
offers "Run again, saving the objects". The scores include the strict mean F1.

## Settings

Settings (the gear in the browser's top bar; the app menu's Settings… on the desktop):

- **Computing** › **Run analyses on**: Automatic, CPU or GPU, the same as `--device`. It
  names the GPU, or says none was found; "How to use a GPU" gives the install command.
- **Folders**: where FluoroStats runs are saved, and the folders it reads from.
- **Keyboard**: single-key shortcuts on or off. The keyboard sheet (? in the top bar)
  lists every shortcut.
- **Updates** (desktop app): the version, and **Check for Updates…**.

## Running it from Python

The browser interface is built from the source, so it needs a clone of the repository,
[Node.js](https://nodejs.org) (the project builds with Node 22) and Python 3.11 or newer:

```bash
git clone https://github.com/rsiegemit/fluorostats.git
cd fluorostats
(cd gui && npm ci && npm run build)
pip install -e ".[gui]"
fluorostats gui
```

Your browser opens on the interface. `fluorostats gui` takes:

| Option | What it does |
|---|---|
| `--root FOLDER` | A folder the interface may open files from. Repeat it for several folders. Default: your home folder |
| `--port N` | The port to listen on. Default: any free port |
| `--no-browser` | Print the address instead of opening a browser |
| `--workdir FOLDER` | Where runs keep their logs and default outputs. Default: `~/.fluorostats/gui` |
| `--max-jobs N` | Analyses that run at once; the others wait in the queue. Default: 1 |
| `--previews N` | Live previews kept in memory for their overlays and 3D views. Default: 4 |

It stays on your computer: the server listens only on `127.0.0.1`, every launch makes a
new access token that is part of the address it opens, and it reads files only inside the
`--root` folders and its own work folder. Stop it with Ctrl+C in the terminal. The browser
interface does not update itself; update the clone (`git pull`, rebuild) instead.

## The desktop app

The desktop app is this interface in one window, with the platform's menu bar, Open and
Save dialogs, drag and drop, and Show in Finder. Only one copy runs at a time: opening it
again brings the window forward. Stacks and dataset folders also open from Finder's Open
With, from a drop on the Dock icon, or with `open -a FluoroStats <path>`.

- **Its own engine.** The app runs its own copy of the engine, apart from any Python
  environment, so it and `fluorostats gui` can be different versions; the app's version is
  in Settings. It computes on the CPU only: its engine does not carry CUDA.
- **Its own data.** It keeps its runs and remembered state (recent stacks, the open stack,
  the experiment being set up) in its data folder: `~/Library/Application
  Support/FluoroStats` on macOS, `%APPDATA%\FluoroStats` on Windows. They do not appear in
  `fluorostats gui`.
- **Long runs.** Closing the window or quitting during a run asks whether to keep it
  running. Kept running on macOS, the app steps into the background; when the run ends, its
  Dock icon shows a badge and bounces once (and macOS shows a notification where the app
  may send them). On Windows the window is minimised and its taskbar button flashes when
  the run ends.
- **Folder access on macOS.** macOS asks before an app reads your Downloads, Documents or
  Desktop folder, or an external or network drive. If FluoroStats was not allowed, turn it
  on in System Settings › Privacy & Security › Files and Folders; the app says so and can
  open that page.
- **Updates.** The app checks for a newer version when it opens and once a day, and
  installs it only when you choose **Update now**.

### Building the app from source

The app is a [Tauri](https://tauri.app) shell (`desktop/`) around a frozen copy of the
interface's server. Building it needs Node.js, Rust (`cargo`) and
[uv](https://docs.astral.sh/uv/) (on Windows, run the scripts in Git Bash):

```bash
desktop/scripts/build-sidecar.sh   # test, build the interface, freeze the engine into desktop/src-tauri/engine/
cd desktop && npm ci && npx tauri build --config '{"bundle":{"createUpdaterArtifacts":false}}'
```

The engine is frozen with the library versions pinned in
`desktop/engine-requirements.txt`, and `build-sidecar.sh` first runs the test suite
against exactly those versions (`SKIP_ENGINE_TESTS=1` skips it). On macOS, run
`desktop/scripts/sign-engine.sh` before `tauri build`: it signs the frozen engine (ad hoc
unless `APPLE_SIGNING_IDENTITY` names a Developer ID), as Apple silicon will not run
unsigned code. The build writes `FluoroStats.app` and a `.dmg` on macOS, and an installer
`.exe` on Windows, under `desktop/src-tauri/target/release/bundle/`. A debug build
(`npm run build:debug` in `desktop/`) is a separate app, "FluoroStats Dev", with its own
data folder; `FLUOROSTATS_DATA_DIR` names another data folder for any build.
