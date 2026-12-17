"""Synthetic data for the GUI end-to-end tests.

    python gui/scripts/make_fixtures.py DEST

Fills the empty or missing folder DEST with the pytest GUI tree
(``tests/gui_data.make_tree``: conditions ``A``/``B``, a blank, a 2D image, a
manifest and a finished run) plus a two-condition experiment folder::

    experiment/Control/{blank,c1,c2}.tif
    experiment/Treated/{blank,t1,t2}.tif

and a three-condition folder for the folder analyses, one file of it not an image::

    quant/{Control,Treated,Mixed}/{c,t,m}{1,2}.tif, quant/Treated/broken.tif

and a per-sample results table for the table commands (statistics, figures)::

    tables/samples.csv: group (Control, Treated), sample, area_fraction, n_components
    tables/one_measure.csv: condition (ctrl, treated), area

and, for agreement, trend and segmentation scores, counts by two methods over a
time course and a label image with its ground truth::

    tables/counts.csv: day (d1, d3, d7), sample, auto_count, manual_count
    labels/{pred,truth}.tif

and a method comparison with no groups, one row per image and one column per method::

    tables/per_image_methods.csv: image, reference, method_a, method_b

and a two-condition Live/Dead folder, two-channel stacks (live 0, dead 1) whose
dead cells grow with depth and with the culture day::

    livedead/{Day1,Day5}/{d1,d5}_{1,2}.tif

and the same as OME-TIFFs that name their dyes (Calcein AM, Ethidium homodimer), with one
Day5 stack on a nuclear and a far-red dye (DAPI, Alexa Fluor 647) instead::

    stains/Day1/{a1,a2}.tif, stains/Day5/{b1,b2,b3}.tif (b3: DAPI, Alexa Fluor 647)

and a two-condition folder of 2D images for the per-object shape measures, round
objects pointing every way against long ones sharing a direction::

    cells2d/{Round,Long}/{round,long}{1,2,3}.tif
    cells2d truth/{round,long}{1,2,3}_mask.tif

and nine conditions of 2D images, one with a long name with %, µ and a dash, to lay out
many conditions on a chart, each image with a PNG preview beside it that no run reads::

    many/{Gel 1 d, …, Long condition name – …}/{a,b}.tif (+ a.png)

and seven and twelve conditions of 2D images whose neighbours share their means and
whose means sit among their own samples, to lay out mean values that could collide::

    crowd/{7,12}/Group {01,…}/{a,b,c}.tif

and a flat time course, its conditions only in the file names (numbered replicates,
two spellings) and one blank beside them::

    Series A/{2h_1,2h_2,8 h (1),8 h (2),16 h (1),16 h (2),48 h (1),48 h (2)}.tif
    Series A/Lab Gel no fluoro (1).tif

and, for join, a run's per-stack table of 18 columns and manual counts of six of its
eight stacks (sharing condition and stack)::

    join/run_table.csv, join/manual_counts.csv

and inputs the analyses refuse or flag: a depth experiment whose "All zero" blank is
all zero, and a folder of stacks holding a blank, a truncated stack and a 2D image::

    edge/depth/{Normal,All zero}/{blank,s1,s2}.tif
    edge/quant/A/{a1,a2,blank}.tif, edge/quant/B/{b1,b2,cut,flat}.tif

and a folder whose names look like blanks: a Control condition's samples and a blank::

    named/Control/{Control 1,Control 2}.tif, named/Treated/{t1,t2,blank}.tif

and layouts a fill must read honestly (`make_layouts`): files that cannot be read, stacks two
levels down, the same condition names under two batches, and twelve conditions of 2D images::

    corrupt/{Good,Mixed}/…, nested/{Control,Treated}/{day 1,day 7}/…, batches/{batch A,batch B}/…
    twelve/{Group 01,…,Group 12}/{a,b}.tif

and a folder of OME-TIFFs that each hold three images (series), and a folder with a file named like a
blank beside its condition folders::

    multiseries/{Ctrl,Drug}/{ctrl,drug}.ome.tif
    loose/{A,B}/{a,b}{1,2}.tif, loose/no TRITC 1.tif

and folders each holding the planes of three z-stacks, one of them beside an overview picture::

    planefolders/{Ctrl,Drug,Mixed}/Series00{1,2,3}_z0{0..},  planefolders/Mixed/overview.tif

and condition folders whose fields are each saved as one file per channel::

    chfiles/{Ctrl,Drug}/{Ctrl,Drug}{1,2,3}_C{0,1}.tif

and two imaging days, folders named by date, each holding the same file names::

    sessions/{2026-03-01,2026-03-08}/{Ctrl,Drug}_{1,2}.tif

and a Live/Dead folder whose first stack by name was imaged with other dyes (an add-on)::

    addon/Day1/{a0 (DAPI, Alexa Fluor 647), a1, a2, a3}.tif

and touching nuclei with no neck between them, for the dense-nuclei options::

    dense/{Sparse,Packed}/{s,p}{1,2}.tif (z-stacks), dense2d/... (2D images)

and a spheroid's packed nuclei, which the default joins, for the preset suggestion::

    spheroid/Packed/sph1.tif
"""

from __future__ import annotations

import sys
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(REPO / "tests"))

import numpy as np  # noqa: E402
import tifffile  # noqa: E402
from skimage.measure import label as label_objects  # noqa: E402
from gui_data import SHAPE, XY_UM, Z_UM, droplets, make_tree, write_stack  # noqa: E402

EXPERIMENT = {"Control": ("c1", "c2"), "Treated": ("t1", "t2")}


def make_experiment(root: Path) -> dict[str, str]:
    """Two conditions, each with a blank and two stacks; treated stacks are brighter."""
    paths: dict[str, str] = {}
    for i, (condition, labels) in enumerate(EXPERIMENT.items()):
        folder = root / "experiment" / condition
        folder.mkdir(parents=True)
        paths[f"{condition}/blank"] = write_stack(folder / "blank.tif", np.full(SHAPE, 100.0))
        for j, label in enumerate(labels):
            vol = droplets(seed=10 * i + j, factor=1.5 + 1.5 * i)
            paths[f"{condition}/{label}"] = write_stack(folder / f"{label}.tif", vol)
    return paths


QUANT = {"Control": ("c1", "c2"), "Treated": ("t1", "t2"), "Mixed": ("m1", "m2")}


def make_quant(root: Path) -> dict[str, str]:
    """A three-condition folder for the folder analyses (all-pairs tests), with one
    file that is not an image, so the run skips it and writes failures.csv."""
    paths: dict[str, str] = {}
    for i, (condition, labels) in enumerate(QUANT.items()):
        folder = root / "quant" / condition
        folder.mkdir(parents=True)
        for j, label in enumerate(labels):
            vol = droplets(seed=20 + 10 * i + j, factor=1.5 + i)
            paths[f"quant/{condition}/{label}"] = write_stack(folder / f"{label}.tif", vol)
    broken = root / "quant" / "Treated" / "broken.tif"
    broken.write_bytes(b"not a TIFF")
    paths["quant/broken"] = str(broken)
    return paths


def make_table(root: Path) -> dict[str, str]:
    """Four samples per group; Treated covers more area and has more pieces."""
    folder = root / "tables"
    folder.mkdir()
    rows = ["group,sample,area_fraction,n_components"]
    for g, (group, base) in enumerate((("Control", 0.20), ("Treated", 0.45))):
        rows += [
            f"{group},{group[0]}{i + 1},{base + 0.02 * i:.2f},{10 + 5 * g + i}" for i in range(4)
        ]
    table = folder / "samples.csv"
    table.write_text("\n".join(rows) + "\n", encoding="utf-8")
    # two groups, one measure: every tool but the agreement of two measures
    one = ["condition,area"] + [
        f"{group},{base + 1.7 * i:.1f}"
        for group, base in (("ctrl", 12.0), ("treated", 19.0))
        for i in range(4)
    ]
    one_measure = folder / "one_measure.csv"
    one_measure.write_text("\n".join(one) + "\n", encoding="utf-8")
    return {"tables/samples": str(table), "tables/one_measure": str(one_measure)}


def make_methods(root: Path) -> dict[str, str]:
    """Counts by two methods over a time course (day 1 < 3 < 7, rising), and a label
    image scored against its ground truth: one object matched, one missed."""
    rng = np.random.default_rng(3)
    rows = ["day,sample,auto_count,manual_count"]
    for d, day in enumerate(("d1", "d3", "d7")):
        for i in range(5):
            truth = 20 + 15 * d + rng.normal(0, 3)
            auto, manual = truth + rng.normal(1, 1.5), truth + rng.normal(0, 1.5)
            rows.append(f"{day},{day}_{i + 1},{auto:.1f},{manual:.1f}")
    table = root / "tables" / "counts.csv"
    table.write_text("\n".join(rows) + "\n", encoding="utf-8")
    folder = root / "labels"
    folder.mkdir()
    truth_labels = np.zeros((64, 64), np.uint16)
    truth_labels[8:24, 8:24] = 1
    truth_labels[36:56, 36:56] = 2
    pred = truth_labels.copy()
    pred[36:56, 36:56] = 0
    tifffile.imwrite(folder / "truth.tif", truth_labels)
    tifffile.imwrite(folder / "pred.tif", pred)
    # a method comparison: one row per image, one column per method, no column of groups
    compare = ["image,reference,method_a,method_b"]
    for i in range(10):
        truth = 0.05 + 0.04 * i + rng.normal(0, 0.01)
        a, b = truth + rng.normal(0, 0.01), 1.3 * truth + rng.normal(0, 0.01)
        compare.append(f"img{i + 1:02d},{truth:.4f},{a:.4f},{b:.4f}")
    per_image = root / "tables" / "per_image_methods.csv"
    per_image.write_text("\n".join(compare) + "\n", encoding="utf-8")
    return {
        "tables/counts": str(table),
        "tables/per_image_methods": str(per_image),
        "labels/pred": str(folder / "pred.tif"),
    }


def make_join(root: Path) -> dict[str, str]:
    """A run's per-stack table of 18 columns and a sheet of manual counts for six of
    its eight stacks, sharing condition and stack: joined, they hold both methods."""
    rng = np.random.default_rng(5)
    folder = root / "join"
    folder.mkdir()
    measures = [f"measure_{i}" for i in range(1, 16)]
    run = [",".join(["condition", "stack", "auto_count", *measures])]
    manual = ["stack,manual_count,condition"]
    for condition, prefix, base in (("Control", "c", 20), ("Treated", "t", 40)):
        for i in range(1, 5):
            truth = base + 4 * i + rng.normal(0, 2)
            cells = [f"{v:.2f}" for v in rng.uniform(0, 1, len(measures))]
            run.append(
                ",".join([condition, f"{prefix}{i}", f"{truth + rng.normal(1, 1):.1f}", *cells])
            )
            if i < 4:
                manual.append(f"{prefix}{i},{truth + rng.normal(0, 1):.1f},{condition}")
    (folder / "run_table.csv").write_text("\n".join(run) + "\n", encoding="utf-8")
    (folder / "manual_counts.csv").write_text("\n".join(manual) + "\n", encoding="utf-8")
    return {"join/run_table": str(folder / "run_table.csv")}


LIVEDEAD = {"Day1": 0.15, "Day5": 0.5}  # share of cells that are dead, at the bottom slice


def cells(seed: int, dead_share: float) -> np.ndarray:
    """(Z, 2, Y, X): round cells on a dim background, live in channel 0 and dead in 1;
    deeper cells are more often dead (up to ``dead_share`` at the last slice)."""
    rng = np.random.default_rng(seed)
    nz, ny, nx = SHAPE
    vol = rng.normal(20.0, 2.0, (nz, 2, ny, nx)).clip(0)
    y, x = np.indices((ny, nx))
    for _ in range(60):
        cz, cy, cx = rng.integers(1, nz - 1), rng.integers(6, ny - 6), rng.integers(6, nx - 6)
        dead = rng.random() < dead_share * cz / (nz - 1)
        disc = (y - cy) ** 2 + (x - cx) ** 2 <= 9
        for z in range(cz - 1, cz + 2):
            vol[z, int(dead)][disc] = 400.0
    return vol.astype(np.float32)


def make_livedead(root: Path) -> dict[str, str]:
    """Two culture days, two two-channel stacks each."""
    paths: dict[str, str] = {}
    for i, (day, share) in enumerate(LIVEDEAD.items()):
        folder = root / "livedead" / day
        folder.mkdir(parents=True)
        for j in range(2):
            path = folder / f"d{day.removeprefix('Day')}_{j + 1}.tif"
            tifffile.imwrite(
                path,
                cells(40 + 10 * i + j, share),
                imagej=True,
                resolution=(1 / XY_UM, 1 / XY_UM),
                metadata={"spacing": Z_UM, "unit": "um", "axes": "ZCYX"},
            )
            paths[f"livedead/{day}/{path.stem}"] = str(path)
    return paths


# The channel names of the stains folder's stacks: a live and a dead dye, and one stack on others.
LIVE_DEAD_NAMES, OTHER_NAMES = ["Calcein AM", "Ethidium homodimer"], ["DAPI", "Alexa Fluor 647"]


def make_stains(root: Path) -> dict[str, str]:
    """Live/Dead stacks whose files name their dyes, two per culture day, and on Day5 one
    more stained with a nuclear and a far-red dye: no live or dead channel to measure."""
    paths: dict[str, str] = {}
    stacks = [("Day1", "a1", LIVE_DEAD_NAMES), ("Day1", "a2", LIVE_DEAD_NAMES)]
    stacks += [
        ("Day5", "b1", LIVE_DEAD_NAMES),
        ("Day5", "b2", LIVE_DEAD_NAMES),
        ("Day5", "b3", OTHER_NAMES),
    ]
    for k, (day, name, channels) in enumerate(stacks):
        folder = root / "stains" / day
        folder.mkdir(parents=True, exist_ok=True)
        path = folder / f"{name}.tif"
        write_named(path, 70 + k, LIVEDEAD[day], channels)
        paths[f"stains/{day}/{name}"] = str(path)
    return paths


def write_named(path: Path, seed: int, dead_share: float, channels: list[str]) -> None:
    """A two-channel OME-TIFF of cells whose file names its channels."""
    tifffile.imwrite(
        path,
        cells(seed, dead_share),
        ome=True,
        metadata={
            "axes": "ZCYX",
            "Channel": {"Name": channels},
            **{f"PhysicalSize{a}": XY_UM for a in "XY"},
            "PhysicalSizeZ": Z_UM,
        },
    )


def make_addon(root: Path) -> dict[str, str]:
    """A Live/Dead dataset whose first stack by name is an add-on imaged with other dyes, as an
    extra stack added to a folder later is: opened first, its preview has no dead channel to measure."""
    folder = root / "addon" / "Day1"
    folder.mkdir(parents=True)
    paths: dict[str, str] = {}
    stacks = [("a0", OTHER_NAMES), *[(f"a{i}", LIVE_DEAD_NAMES) for i in (1, 2, 3)]]
    for k, (name, channels) in enumerate(stacks):
        write_named(folder / f"{name}.tif", 90 + k, LIVEDEAD["Day1"], channels)
        paths[f"addon/Day1/{name}"] = str(folder / f"{name}.tif")
    return paths


CELLS2D = {"Round": (1.2, None), "Long": (2.6, 30.0)}  # axis ratio, shared direction (deg) or None


# The ellipses' brightness and a level between it and the background, for their true labels.
ELLIPSE_VALUE = 400.0
ELLIPSE_LEVEL = 200.0


def ellipses(seed: int, ratio: float, direction: float | None) -> np.ndarray:
    """(Y, X): bright ellipses on a dim background, ``ratio`` long to short, pointing
    near ``direction`` degrees (random when None), apart from one another."""
    rng = np.random.default_rng(seed)
    img = rng.normal(20.0, 2.0, (160, 160))
    y, x = np.indices(img.shape)
    for k in range(16):
        cy, cx = 20 + 40 * (k // 4), 20 + 40 * (k % 4)
        angle = np.radians(
            (direction if direction is not None else rng.uniform(0, 180)) + rng.normal(0, 8)
        )
        u = (x - cx) * np.cos(angle) + (y - cy) * np.sin(angle)
        v = -(x - cx) * np.sin(angle) + (y - cy) * np.cos(angle)
        b = 3.5 + rng.uniform(0, 1.5)
        img[(u / (b * ratio)) ** 2 + (v / b) ** 2 <= 1] = ELLIPSE_VALUE
    return img.astype(np.float32)


# Dense nuclei: pairs of touching Gaussian nuclei whose union has no neck, in calibrated
# stacks (z, y, x µm) and 2D images, the same in every file of a condition but its seed.
DENSE_UM = (2.0, 0.5, 0.5)
DENSE_PAIRS = {"Sparse": 2, "Packed": 4}


def dense_nuclei(pairs: int, seed: int, shape: tuple[int, ...]) -> np.ndarray:
    """``pairs`` pairs of touching nuclei (σ 2.5 µm, 6 µm apart) fading with depth, on noise."""
    rng = np.random.default_rng(seed)
    step = np.array(DENSE_UM[-len(shape) :]).reshape(-1, *[1] * len(shape))
    um = np.indices(shape).astype(float) * step
    img = np.zeros(shape)
    depth = [shape[0] * DENSE_UM[0] / 2] if len(shape) == 3 else []
    for k in range(pairs):
        y = (k + 0.5) * shape[-2] * DENSE_UM[-2] / pairs
        for dx in (-3.0, 3.0):
            c = [*depth, y, shape[-1] * DENSE_UM[-1] / 2 + dx]
            img += np.exp(-sum((u - ci) ** 2 for u, ci in zip(um, c)) / (2 * 2.5**2))
    if len(shape) == 3:
        img *= np.linspace(1.0, 0.5, shape[0])[:, None, None]
    return (1000 * img + rng.normal(30, 3, shape)).astype(np.float32)


def make_dense(root: Path) -> dict[str, str]:
    """dense/{Sparse,Packed}/{s,p}{1,2}.tif stacks and dense2d/ images of `dense_nuclei`."""
    paths: dict[str, str] = {}
    for kind, shape in (("dense", (12, 64, 48)), ("dense2d", (64, 48))):
        for i, (condition, pairs) in enumerate(DENSE_PAIRS.items()):
            folder = root / kind / condition
            folder.mkdir(parents=True)
            for j in (1, 2):
                path = folder / f"{condition[0].lower()}{j}.tif"
                meta = {"unit": "um"}
                if len(shape) == 3:
                    meta |= {"spacing": DENSE_UM[0], "axes": "ZYX"}
                img = dense_nuclei(pairs, 100 * i + j, shape)
                res = (1 / DENSE_UM[1], 1 / DENSE_UM[2])
                tifffile.imwrite(path, img, imagej=True, resolution=res, metadata=meta)
                paths[f"{kind}/{condition}/{path.stem}"] = str(path)
    return paths


def make_spheroid(root: Path) -> dict[str, str]:
    """spheroid/Packed/sph1.tif: nuclei 12 µm across packed edge to edge
    (`test_dense_hint.nuclei`), which `dense_hint` judges dense: Explore suggests the preset."""
    from test_dense_hint import PX, nuclei

    folder = root / "spheroid" / "Packed"
    folder.mkdir(parents=True)
    path = folder / "sph1.tif"
    img = nuclei(0, planes=6).astype(np.float32)
    meta = {"unit": "um", "spacing": 2.0, "axes": "ZYX"}
    tifffile.imwrite(path, img, imagej=True, resolution=(1 / PX, 1 / PX), metadata=meta)
    return {"spheroid/Packed/sph1": str(path)}


def make_cells2d(root: Path) -> dict[str, str]:
    """2D images for the per-object shape measures: round objects pointing every way,
    and long ones sharing one direction, three images each."""
    paths: dict[str, str] = {}
    for i, (condition, (ratio, direction)) in enumerate(CELLS2D.items()):
        folder = root / "cells2d" / condition
        folder.mkdir(parents=True)
        for j in range(3):
            path = folder / f"{condition.lower()}{j + 1}.tif"
            img = ellipses(60 + 10 * i + j, ratio, direction)
            tifffile.imwrite(
                path, img, resolution=(1 / XY_UM, 1 / XY_UM), metadata={"unit": "um"}, imagej=True
            )
            paths[f"cells2d/{condition}/{path.stem}"] = str(path)
            # the true objects of each image, named as it, for scoring a run's own objects
            truth = root / "cells2d truth" / f"{path.stem}_mask.tif"
            truth.parent.mkdir(exist_ok=True)
            tifffile.imwrite(truth, label_objects(img > ELLIPSE_LEVEL).astype(np.uint16))
    return paths


# Nine conditions, in natural order: more than the six first colours, names that collide on a chart.
MANY = (
    "Gel 1 d",
    "Gel 7 d",
    "Gel 14 d",
    "Blend 1 d",
    "Blend 7 d",
    "Blend 14 d",
    "Stack µ 14 d",
    "Stain 14 d (100%)",
    "Long condition name – second acquisition, 10 % w-v gel at 37 °C on a µ-dish",
)


def make_many(root: Path) -> dict[str, str]:
    """Nine conditions of two 2D images each, covering more area condition by condition,
    and a PNG preview beside each first image (a render no analysis may read)."""
    import imageio.v3 as iio

    paths: dict[str, str] = {}
    rng = np.random.default_rng(9)
    for i, condition in enumerate(MANY):
        folder = root / "many" / condition
        folder.mkdir(parents=True)
        for j, stem in enumerate(("a", "b")):
            img = rng.normal(20.0, 2.0, (64, 64))
            side = 12 + 3 * i + 2 * j
            # a bright square with camera noise: cropped to its borders it still has contrast
            img[8 : 8 + side, 8 : 8 + side] = 400.0 + rng.normal(0.0, 2.0, (side, side))
            # calibrated at 1 µm per pixel: these lay out many conditions, and a run asks for a size a file lacks
            tifffile.imwrite(
                folder / f"{stem}.tif",
                img.astype(np.float32),
                imagej=True,
                resolution=(1.0, 1.0),
                metadata={"unit": "um"},
            )
        iio.imwrite(folder / "a.png", (img / 400 * 255).clip(0, 255).astype(np.uint8))
        paths[f"many/{i}"] = str(folder)
    return paths


def make_no_z_step(root: Path) -> dict[str, str]:
    """A dextran-like stack that records its in-plane size (0.8 µm) and no z-step: its depths are in slices."""
    folder = root / "nozstep"
    folder.mkdir(parents=True)
    depth = np.exp(-np.arange(12) / 5.0)[:, None, None]
    stack = (200 * depth * np.ones((12, 32, 32)) + np.random.default_rng(3).normal(0, 2, (12, 32, 32))).clip(0, 255).astype(np.uint8)
    tifffile.imwrite(folder / "zonly.tif", stack, imagej=True, resolution=(1 / 0.8, 1 / 0.8), metadata={"unit": "um", "axes": "ZYX"})
    return {"nozstep": str(folder / "zonly.tif")}


def make_crowd(root: Path) -> dict[str, str]:
    """Seven and twelve conditions of three 2D images each: two close together (the mean
    among them) and one apart, each pair of neighbouring conditions alike."""
    paths: dict[str, str] = {}
    rng = np.random.default_rng(12)
    for n in (7, 12):
        for i in range(n):
            folder = root / "crowd" / str(n) / f"Group {i + 1:02d}"
            folder.mkdir(parents=True)
            for stem, side in zip("abc", (14 + 3 * (i // 2), 15 + 3 * (i // 2), 30), strict=True):
                img = rng.normal(20.0, 2.0, (64, 64))
                img[8 : 8 + side, 8 : 8 + side] = 400.0
                tifffile.imwrite(folder / f"{stem}.tif", img.astype(np.float32))
        paths[f"crowd/{n}"] = str(root / "crowd" / str(n))
    return paths


SERIES = (
    "2h_1",
    "2h_2",
    "8 h (1)",
    "8 h (2)",
    "16 h (1)",
    "16 h (2)",
    "48 h (1)",
    "48 h (2)",
)


def make_series(root: Path) -> dict[str, str]:
    """A flat folder of four time points, two stacks each, and a blank."""
    folder = root / "Series A"
    folder.mkdir(parents=True)
    paths = {
        "series/blank": write_stack(folder / "Lab Gel no fluoro (1).tif", np.full(SHAPE, 100.0))
    }
    for i, name in enumerate(SERIES):
        paths[f"series/{name}"] = write_stack(folder / f"{name}.tif", droplets(seed=70 + i))
    return paths


def make_edge(root: Path) -> dict[str, str]:
    """Inputs the analyses must refuse or flag, file by file: a depth experiment one of
    whose conditions has an all-zero blank, and a folder of stacks holding a blank, a
    truncated stack and a 2D image."""
    paths: dict[str, str] = {}
    for i, (condition, level) in enumerate((("Normal", 100.0), ("All zero", 0.0))):
        folder = root / "edge" / "depth" / condition
        folder.mkdir(parents=True)
        paths[f"edge/depth/{condition}/blank"] = write_stack(
            folder / "blank.tif", np.full(SHAPE, level)
        )
        for j in (1, 2):
            write_stack(folder / f"s{j}.tif", droplets(seed=70 + 10 * i + j))
    quant = root / "edge" / "quant"
    for i, condition in enumerate(("A", "B")):
        (quant / condition).mkdir(parents=True)
        for j in (1, 2):
            write_stack(
                quant / condition / f"{condition.lower()}{j}.tif", droplets(seed=90 + 10 * i + j)
            )
    write_stack(quant / "A" / "blank.tif", np.full(SHAPE, 100.0))
    # the damaged files are in B: a recent run's pictures come from its first condition
    whole = (quant / "A" / "a1.tif").read_bytes()
    (quant / "B" / "cut.tif").write_bytes(whole[: len(whole) // 3])  # the first third of a stack
    flat = droplets(seed=99)[0].astype(np.float32)
    tifffile.imwrite(quant / "B" / "flat.tif", flat, imagej=True, resolution=(1 / XY_UM, 1 / XY_UM))
    paths["edge/quant"] = str(quant)
    return paths


def make_named_like_blanks(root: Path) -> dict[str, str]:
    """A Control condition whose samples are named "Control 1", "Control 2", and a
    blank beside a Treated condition's samples: names that look like blanks, for Run's
    question (never decided from a name)."""
    paths: dict[str, str] = {}
    names = {"Control": ("Control 1", "Control 2"), "Treated": ("t1", "t2")}
    for i, (condition, labels) in enumerate(names.items()):
        (root / "named" / condition).mkdir(parents=True)
        for j, label in enumerate(labels):
            vol = droplets(seed=110 + 10 * i + j, factor=1.5 + i)
            paths[f"named/{condition}/{label}"] = write_stack(
                root / "named" / condition / f"{label}.tif", vol
            )
    # a no-dye stack as a camera gives one: dim noise, so measured as a sample it has contrast
    noise = np.random.default_rng(119).normal(100.0, 2.0, SHAPE)
    blank = write_stack(root / "named" / "Treated" / "blank.tif", noise)
    paths["named/Treated/blank"] = blank
    return paths


def make_layouts(root: Path) -> dict[str, str]:
    """Layouts a fill must read honestly: files that cannot be read beside good stacks, stacks
    two levels down under each condition (a blank at the condition level), a second level
    repeating the same condition names under two batches, and twelve conditions on one chart::

        corrupt/Good/{g1,g2}.tif, corrupt/Mixed/{m1,m2,zero bytes,not a tiff,truncated}.tif
        nested/{Control,Treated}/blank.tif, nested/{Control,Treated}/{day 1,day 7}/{s1,s2}.tif
        batches/{batch A,batch B}/{Control,Treated}/{blank,s1,s2}.tif
        twelve/{Group 01,…,Group 12}/{a,b}.tif
    """
    paths: dict[str, str] = {}
    corrupt = root / "corrupt"
    for i, (condition, stems) in enumerate((("Good", ("g1", "g2")), ("Mixed", ("m1", "m2")))):
        (corrupt / condition).mkdir(parents=True)
        for j, stem in enumerate(stems):
            write_stack(corrupt / condition / f"{stem}.tif", droplets(seed=130 + 10 * i + j))
    mixed = corrupt / "Mixed"
    (mixed / "zero bytes.tif").write_bytes(b"")
    (mixed / "not a tiff.tif").write_text("not a TIFF", encoding="utf-8")
    whole = (mixed / "m1.tif").read_bytes()
    (mixed / "truncated.tif").write_bytes(whole[: len(whole) // 3])
    paths["corrupt"] = str(corrupt)
    for i, condition in enumerate(("Control", "Treated")):
        folder = root / "nested" / condition
        for j, day in enumerate(("day 1", "day 7")):
            (folder / day).mkdir(parents=True)
            for k in (1, 2):
                vol = droplets(seed=150 + 10 * i + 3 * j + k, factor=1.5 + i)
                write_stack(folder / day / f"s{k}.tif", vol)
        write_stack(folder / "blank.tif", np.full(SHAPE, 100.0))
    paths["nested"] = str(root / "nested")
    for i, batch in enumerate(("batch A", "batch B")):
        for j, condition in enumerate(("Control", "Treated")):
            folder = root / "batches" / batch / condition
            folder.mkdir(parents=True)
            write_stack(folder / "blank.tif", np.full(SHAPE, 100.0))
            for k in (1, 2):
                vol = droplets(seed=170 + 10 * i + 3 * j + k, factor=1.5 + j)
                write_stack(folder / f"s{k}.tif", vol)
    paths["batches"] = str(root / "batches")
    # twelve conditions of two 2D images each: the most a chart is laid out for at once
    rng = np.random.default_rng(12)
    for i in range(12):
        folder = root / "twelve" / f"Group {i + 1:02d}"
        folder.mkdir(parents=True)
        for j, stem in enumerate(("a", "b")):
            img = rng.normal(20.0, 2.0, (64, 64))
            side = 10 + 3 * i + 2 * j
            # a bright square with camera noise: cropped to its borders it still has contrast
            img[4 : 4 + side, 4 : 4 + side] = 400.0 + rng.normal(0.0, 2.0, (side, side))
            # calibrated at 1 µm per pixel: these lay out many conditions, and a run asks for a size a file lacks
            tifffile.imwrite(
                folder / f"{stem}.tif",
                img.astype(np.float32),
                imagej=True,
                resolution=(1.0, 1.0),
                metadata={"unit": "um"},
            )
    paths["twelve"] = str(root / "twelve")
    return paths


def make_multiseries(root: Path) -> dict[str, str]:
    """One OME-TIFF of three z-stacks (series) per condition, and, beside two condition folders,
    a file named like a blank."""
    paths: dict[str, str] = {}
    for i, condition in enumerate(("Ctrl", "Drug")):
        folder = root / "multiseries" / condition
        folder.mkdir(parents=True)
        path = folder / f"{condition.lower()}.ome.tif"
        with tifffile.TiffWriter(path, ome=True) as tif:
            for j in range(3):
                vol = droplets(seed=40 + 3 * i + j, factor=1.5 + i).astype(np.uint16)
                tif.write(vol, metadata={"axes": "ZYX", "PhysicalSizeX": XY_UM, "PhysicalSizeY": XY_UM, "PhysicalSizeZ": Z_UM})
        paths[f"multiseries/{condition}"] = str(path)
    loose = root / "loose"
    for condition in ("A", "B"):
        (loose / condition).mkdir(parents=True)
        for j in (1, 2):
            write_stack(loose / condition / f"{condition.lower()}{j}.tif", droplets(seed=50 + j))
    paths["loose/blank"] = write_stack(loose / "no TRITC 1.tif", np.full(SHAPE, 100.0))
    return paths


def make_planes(root: Path) -> dict[str, str]:
    """A folder of the planes of three z-stacks for each condition (Series001_z00.tif, ...), and
    a condition whose plane files sit beside an overview picture, which no run reads as stacks."""
    paths: dict[str, str] = {}
    for i, condition in enumerate(("Ctrl", "Drug", "Mixed")):
        folder = root / "planefolders" / condition
        folder.mkdir(parents=True)
        for j in range(3):
            vol = droplets(seed=60 + 3 * i + j, factor=1.5 + i).astype(np.uint16)
            for z, plane in enumerate(vol):
                tifffile.imwrite(folder / f"Series{j + 1:03d}_z{z:02d}.tif", plane, resolution=(1 / XY_UM, 1 / XY_UM))
        paths[f"planefolders/{condition}"] = str(folder)
    write_stack(root / "planefolders" / "Mixed" / "overview.tif", droplets(seed=70))
    return paths


def make_channel_files(root: Path) -> dict[str, str]:
    """Three fields per condition, each saved as one file per channel (Ctrl1_C0.tif, Ctrl1_C1.tif)."""
    paths: dict[str, str] = {}
    for i, condition in enumerate(("Ctrl", "Drug")):
        folder = root / "chfiles" / condition
        folder.mkdir(parents=True)
        for j in range(3):
            for c in range(2):
                write_stack(folder / f"{condition}{j + 1}_C{c}.tif", droplets(seed=80 + 6 * i + 2 * j + c, factor=1.5 + i))
        paths[f"chfiles/{condition}"] = str(folder)
    return paths


def make_session_folders(root: Path) -> dict[str, str]:
    """Two imaging days, each holding the same file names: the folders say when, the file names say what was done."""
    paths: dict[str, str] = {}
    for d, day in enumerate(("2026-03-01", "2026-03-08")):
        folder = root / "sessions" / day
        folder.mkdir(parents=True)
        for i, condition in enumerate(("Ctrl", "Drug")):
            for j in range(2):
                write_stack(folder / f"{condition}_{j + 1}.tif", droplets(seed=100 + 8 * d + 4 * i + j, factor=1.5 + i))
        paths[f"sessions/{day}"] = str(folder)
    return paths


def make_unlabelled_planes(root: Path) -> dict[str, str]:
    """Plain two-plane TIFFs with no axes metadata: whether the planes are z-slices or channels is the user's to say."""
    folder = root / "unlabelled" / "Ctrl"
    folder.mkdir(parents=True)
    for i in (1, 2, 3):  # one per browser: the answer is kept for the file, on the server they share
        stack = droplets(seed=90 + i, factor=1.5)
        tifffile.imwrite(folder / f"pair{i}.tif", np.stack([stack[0], stack[1]]))
    return {"unlabelled/Ctrl": str(folder)}


def make_fixtures(dest: Path) -> dict[str, str]:
    dest.mkdir(parents=True, exist_ok=True)
    if any(dest.iterdir()):
        raise SystemExit(f"{dest} is not empty")
    parts = (make_tree, make_experiment, make_quant, make_table, make_methods, make_livedead)
    parts += (make_cells2d, make_join, make_series, make_edge, make_many, make_no_z_step)
    parts += (make_named_like_blanks, make_layouts, make_crowd, make_stains, make_multiseries, make_planes, make_channel_files, make_unlabelled_planes, make_session_folders)
    parts += (make_addon, make_dense, make_spheroid)
    return {k: v for make in parts for k, v in make(dest).items()}


if __name__ == "__main__":
    if len(sys.argv) != 2:
        raise SystemExit(__doc__)
    for name, path in make_fixtures(Path(sys.argv[1])).items():
        print(f"{name}: {path}")
