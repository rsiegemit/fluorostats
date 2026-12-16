"""Build-time smoke test of the frozen engine (run by build-sidecar.sh).

The freezer finds modules by following imports, so whatever a library loads lazily
(imagecodecs' codecs, matplotlib's PDF and SVG writers) is left out unless named, and
the app then fails on the user's data. This runs the same small exercise twice:

  <build python> smoke-engine.py expect WORK
      in the build's own environment: writes the fixtures into WORK and records every
      module the exercise loaded and every figure format that saved;
  <engine> -c "$(cat smoke-engine.py)" check WORK
      in the frozen engine: the same exercise, then imports every recorded module.

The check exits non-zero, naming what is missing, when the frozen engine cannot read a
fixture, save a figure, import a module the source install used or record a library's
version or commit in a run's record, or when a worker process of it would not use the lasting
matplotlib cache under WORK/cache (build-sidecar.sh names it, as the app does): a worker
that re-indexes the fonts costs seconds per run.
"""

import importlib
import importlib.machinery
import io
import json
import sys
from pathlib import Path

# compressions a microscope TIFF (or the TIFF planes inside an Olympus .oib) may use;
# the ones the build's tifffile can write become fixtures
COMPRESSIONS = ("lzw", "zlib", "zstd", "lzma", "packbits", "deflate", "webp", "jpeg")
# optional file readers, imported on use (fluorostats.io_vendors)
READERS = ("tifffile", "oiffile", "czifile", "nd2", "readlif.reader")
# modules of the build environment itself, or deliberately left out of the engine
IGNORED = ("__main__", "__mp_main__", "_virtualenv", "sitecustomize", "usercustomize")
EXCLUDED = ("tkinter", "_tkinter", "pytest", "_pytest", "IPython")


def fixture() -> "object":
    import numpy as np

    # two channels, three planes: a small multichannel z-stack
    return (np.arange(2 * 3 * 32 * 32) % 251).astype("uint8").reshape(3, 2, 32, 32)


def write_fixtures(work: Path) -> list[str]:
    import tifffile

    written = []
    for compression in COMPRESSIONS:
        path = work / f"stack_{compression}.tif"
        try:
            tifffile.imwrite(path, fixture(), compression=compression, metadata={"axes": "ZCYX"})
        except Exception:  # this build cannot write it, so it is no fixture
            path.unlink(missing_ok=True)
            continue
        written.append(path.name)
    return written


def read_fixtures(work: Path, names: list[str]) -> list[str]:
    from fluorostats.io import load_auto

    failed = []
    for name in names:
        try:
            arr, _ = load_auto(work / name)
            if arr.size != fixture().size:
                raise ValueError(f"read {arr.shape}")
        except Exception as e:
            failed.append(f"read {name}: {type(e).__name__}: {e}")
    return failed


def save_formats(formats: list[str] | None) -> tuple[list[str], list[str]]:
    """Save one figure in every format matplotlib offers (``formats``: those that must
    work); return the formats that saved and the failures among ``formats``."""
    import matplotlib

    matplotlib.use("Agg")
    import matplotlib.pyplot as plt

    fig, ax = plt.subplots()
    ax.plot([0, 1], [0, 1])
    ax.set_title("µm²")
    saved, failed = [], []
    for fmt in sorted(fig.canvas.get_supported_filetypes()):
        try:
            fig.savefig(io.BytesIO(), format=fmt)
            saved.append(fmt)
        except Exception as e:
            if formats is not None and fmt in formats:
                failed.append(f"save .{fmt}: {type(e).__name__}: {e}")
    plt.close(fig)
    return saved, failed


def make_figure(work: Path) -> list[str]:
    """Run the figure command as a GUI job does (every figure is PNG, PDF and SVG)."""
    from fluorostats.cli import cli

    table = work / "table.csv"
    table.write_text("condition,value\nA,1\nA,2\nA,3\nB,4\nB,5\nB,6\n")
    out = work / "figure"
    try:
        cli(
            ["figure", "strip", str(table), "--output", str(out), "--metric", "value"],
            prog_name="fluorostats",
            standalone_mode=False,
        )
    except Exception as e:
        return [f"figure: {type(e).__name__}: {e}"]
    missing = [ext for ext in ("png", "pdf", "svg") if not list(out.glob(f"*.{ext}"))]
    return [f"figure: no .{ext} written" for ext in missing]


def compare_three(work: Path) -> list[str]:
    """Run the statistics on three conditions as a GUI job does: the pairs and the
    Kruskal–Wallis omnibus across them (the step a frozen pandas once broke)."""
    from fluorostats.cli import cli

    table = work / "three.csv"
    rows = [
        f"{c},{v}" for c, base in (("A", 1), ("B", 4), ("C", 7)) for v in (base, base + 1, base + 2)
    ]
    table.write_text("condition,value\n" + "\n".join(rows) + "\n")
    out = work / "stats"
    try:
        cli(
            ["stats", str(table), "--output", str(out), "--metric", "value", "--analysis", "pairs"],
            prog_name="fluorostats",
            standalone_mode=False,
        )
    except Exception as e:
        return [f"stats on 3 conditions: {type(e).__name__}: {e}"]
    return (
        [] if (out / "omnibus.csv").is_file() else ["stats on 3 conditions: no omnibus.csv written"]
    )


def codec_modules() -> list[str]:
    """Every compiled codec module the imagecodecs package ships."""
    import imagecodecs

    root = Path(imagecodecs.__file__).parent
    suffixes = tuple(importlib.machinery.EXTENSION_SUFFIXES)
    # "_lzw.abi3.so" and "_lzw.cpython-313-darwin.so" are both the module "_lzw"
    names = {p.name.split(".", 1)[0] for p in root.iterdir() if p.name.endswith(suffixes)}
    return sorted(f"imagecodecs.{n}" for n in names)


def recorded_versions() -> list[str]:
    """Every library version a run records (report.environment), none missing: the
    frozen engine reads them from metadata the freezer copies only when asked; and the
    commit of the code, which it reads from the file build-sidecar.sh writes."""
    from fluorostats.report import environment

    env = environment()
    missing = [f"a run records no version of {p}" for p, v in env["packages"].items() if v is None]
    return missing + ([] if env["fluorostats_commit"] else ["a run records no commit"])


def import_all(names: list[str]) -> list[str]:
    failed = []
    for name in names:
        try:
            importlib.import_module(name)
        except Exception as e:
            failed.append(f"import {name}: {type(e).__name__}: {e}")
    return failed


def worker_cache(work: Path) -> list[str]:
    """A worker process's matplotlib cache folder, which must lie in WORK/cache."""
    import os
    from concurrent.futures import ProcessPoolExecutor

    with ProcessPoolExecutor(max_workers=1) as pool:
        found = pool.submit(os.getenv, "MPLCONFIGDIR").result()
    expected = work / "cache"
    if found and Path(found).is_relative_to(expected):
        return []
    return [f"a worker's matplotlib cache is {found}, not under {expected}"]


def loaded() -> list[str]:
    return sorted(name for name in sys.modules if name.split(".")[0] not in IGNORED + EXCLUDED)


def expect(work: Path) -> None:
    work.mkdir(parents=True, exist_ok=True)
    fixtures = write_fixtures(work)
    if "stack_lzw.tif" not in fixtures:
        sys.exit("smoke: the build environment cannot write an LZW TIFF")
    problems = read_fixtures(work, fixtures) + make_figure(work) + compare_three(work)
    problems += import_all(list(READERS)) + recorded_versions()
    # a codec whose vendor library the wheel does not ship (on Windows: heif, jetraw,
    # jpegxs) fails in the source install too, so the engine cannot offer it either; the
    # check then asks only for the codecs that did import here
    for unusable in import_all(codec_modules()):
        print(f"smoke: not offered: {unusable}")
    formats, _ = save_formats(None)
    if problems:
        sys.exit("smoke: the source install itself fails:\n  " + "\n  ".join(problems))
    plan = {"fixtures": fixtures, "formats": formats, "modules": loaded()}
    (work / "expect.json").write_text(json.dumps(plan, indent=1))
    print(
        f"smoke: {len(fixtures)} fixtures, {len(formats)} formats, {len(plan['modules'])} modules"
    )


def check(work: Path) -> None:
    plan = json.loads((work / "expect.json").read_text())
    problems = read_fixtures(work, plan["fixtures"]) + make_figure(work) + compare_three(work)
    problems += save_formats(plan["formats"])[1]
    problems += import_all(plan["modules"]) + worker_cache(work) + recorded_versions()
    if problems:
        sys.exit(
            "smoke: the frozen engine lacks what the source install uses:\n  "
            + "\n  ".join(problems)
        )
    print(
        f"smoke: the frozen engine read {len(plan['fixtures'])} fixtures, saved "
        f"{len(plan['formats'])} formats and imported {len(plan['modules'])} modules"
    )


if __name__ == "__main__":
    {"expect": expect, "check": check}[sys.argv[1]](Path(sys.argv[2]))
