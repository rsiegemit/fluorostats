"""The preset's values and the dense-nuclei hint's limits that docs/SEGMENTATION.md and the
README print, and the spheroid constants and columns that docs/spheroids.md prints, are the
code's (`presets.PRESETS`, `dense_hint`, `spheroid`): a retuned value fails here until the
docs say it too."""

import re
from pathlib import Path

import numpy as np
import pytest

from fluorostats import dense_hint, presets, spheroid
from fluorostats.cli import cli

ROOT = Path(__file__).parents[1]
SEGMENTATION = (ROOT / "docs" / "SEGMENTATION.md").read_text("utf-8")
README = (ROOT / "README.md").read_text("utf-8")
DENSE = presets.PRESETS[presets.DENSE_NUCLEI].settings


def _number(text: str) -> float:
    return float(re.match(r"-?[\d.]+", text).group())


def _value(text: str):
    """A table cell's value: the first word, as a number when it is one."""
    word = text.strip().strip("`").split()[0].strip("`")
    if word in ("on", "off"):  # a switch (--noise-guard)
        return word == "on"
    return _number(word) if re.match(r"-?[\d.]+$", word) else word


def _preset_table() -> dict[str, tuple[str, str]]:
    section = SEGMENTATION.split("### dense_nuclei", 1)[1].split("\n\n", 2)[1]
    rows = [r.split("|")[1:4] for r in section.splitlines() if r.startswith("| ")]
    return {name.strip().strip("`"): (v3.strip(), v2.strip()) for name, v3, v2 in rows[1:]}


def test_the_preset_table_is_the_presets_values():
    table = _preset_table()
    for command, column in (("quant3d", 0), ("quant2d", 1)):
        own = DENSE[command]
        shown = {}
        for name, cells in table.items():
            cell = cells[column]
            if name == "size limit":  # "`--min-size-um3 50`"
                flag, value = cell.strip("`").split()
                shown[flag.removeprefix("--").replace("-", "_")] = _number(value)
            elif cell != "(3D only)":
                shown[name.removeprefix("--").replace("-", "_")] = _value(cell)
        # every value the preset sets but the pixel radius it clears (0, as the µm one replaces
        # it) is shown as set; a setting it leaves is shown at the command's default, or unused
        defaults = {p.name: p.default for p in cli.commands[command].params}
        for name, value in shown.items():
            want = own.get(name, defaults.get(name))
            assert value == "(unused)" or value == want, (command, name, value, want)
        assert {k for k in own if k != "bg_radius"} <= set(shown), command


def test_the_readme_gives_the_presets_values():
    q3 = DENSE["quant3d"]
    row = next(line for line in README.splitlines() if line.startswith("| `--preset`"))
    given = row.split("`dense_nuclei`", 1)[1]
    flags = dict(re.findall(r"--([a-z0-9-]+) ([^ `]+)", given))
    for flag, value in flags.items():
        expect = q3[flag.replace("-", "_")]
        assert (flag, _value(value)) == (flag, expect), flag
    # the row names every setting the preset fills (--noise-guard has no value to print), but
    # the pixel radius it clears (0, as the µm one replaces it)
    named = {flag.replace("-", "_") for flag in re.findall(r"--([a-z0-9-]+)", given)}
    assert {k for k in q3 if k != "bg_radius"} - named == set()
    prose = " ".join(README.split("### Dense nuclei / spheroids", 1)[1].split("```", 1)[0].split())
    assert f"an {q3['bg_radius_um']:g} µm background radius" in prose
    assert f"{q3['min_size_um3']:g} µm³ size limit" in prose
    assert f"a {q3['split_min_distance_um']:g} µm split" in prose
    assert f"{q3['threshold']} threshold" in prose
    assert (q3["sigma"], q3["opening"]) == (0.0, "none")  # "no smoothing", "no opening"
    assert "no smoothing" in prose and "no opening" in prose


def _hint_section() -> str:
    return " ".join(
        SEGMENTATION.split("**What triggers it.**", 1)[1].split("**How the limits")[0].split()
    )


def test_the_hint_page_gives_dense_hints_constants():
    text = _hint_section()
    assert f"up to {dense_hint.MAX_PLANES} z-slices" in text
    assert f"about {dense_hint.GRID_UM:g} µm a pixel" in text
    assert f"at most {dense_hint.BLOCK_UM:g} µm across" in text
    assert f"times {dense_hint.THRESHOLD_SCALE:g}" in text
    sigmas = [f"{s:g}" for s in dense_hint.SIGMAS_UM]
    assert f"σ = {', '.join(sigmas[:-1])} and {sigmas[-1]} µm" in text
    assert dense_hint.STRONG == 0.25 and "a quarter of its 99th percentile" in text


@pytest.mark.parametrize(
    "measure, limit",
    [
        ("blob scale σ", f"{dense_hint.MIN_SIGMA_UM:g} to {dense_hint.MAX_SIGMA_UM:g} µm"),
        ("blobs found", f"at least {dense_hint.MIN_BLOBS}"),
        ("holds {} or more".format(dense_hint.JOINED_BLOBS), f"at least {dense_hint.MIN_JOINED:g}"),
        ("median roundness", f"at least {dense_hint.MIN_ROUND:g}"),
        ("median size of those joined regions", f"at least {dense_hint.MIN_REGION_BLOBS:g}"),
    ],
)
def test_the_hint_limits_table_is_dense_hints(measure, limit):
    lines = SEGMENTATION.split("It suggests the preset only when", 1)[1].splitlines()
    (row,) = [r for r in lines if r.startswith("| ") and measure in r]
    assert row.split("|")[2].strip() == limit


def test_the_noise_guard_row_gives_segments_constants():
    from fluorostats import segment

    words = {0.5: "half", 1.0: "one", 2.0: "twice"}
    (row,) = [r for r in SEGMENTATION.splitlines() if r.startswith("| `--noise-guard/")]
    assert f"within {words[segment.NOISE_CLOSE_SIGMA]} a pixel-noise level" in row
    assert segment.NOISE_PIECES_CLOSE == 1.0 and "into more pieces than objects" in row
    assert f"or within {words[segment.NOISE_DETECT_SIGMA]} level" in row
    assert f"more than {words[segment.NOISE_PIECES]} as many" in row
    assert f"raised in {words[segment.NOISE_STEP_SIGMA]} noise levels" in row


# The analysis commands (README, "Every analysis command") and where "All CLI Options" documents
# each: quant3d and quant2d a table, one row an option, the first column naming it; depth, domains
# and viability a shared block of prose and command lines.
ANALYSES = {
    "quant3d": "quant3d",
    "quant2d": "quant2d",
    "depth": "depth / viability / formats",
    "domains": "depth / viability / formats",
    "viability": "depth / viability / formats",
}


def _documented(command: str) -> set[str]:
    section = README.split("## All CLI Options", 1)[1].split("\n## ", 1)[0]
    block = section.split(f"<summary>fluorostats {ANALYSES[command]}</summary>", 1)[1]
    block = block.split("</details>", 1)[0]
    if command in ("quant3d", "quant2d"):  # a row's first column, not any mention in a description
        block = " ".join(r.split("|")[1] for r in block.splitlines() if r.startswith("| `"))
    return set(re.findall(r"--[a-z0-9-]+", block))


@pytest.mark.parametrize("command", ANALYSES)
def test_every_option_of_an_analysis_command_is_in_the_readmes_options(command):
    # a hidden option (click's own flag) is documented nowhere by design; none is hidden now
    options = {
        o
        for p in cli.commands[command].params
        if not getattr(p, "hidden", False)
        for o in (*p.opts, *p.secondary_opts)
        if o.startswith("--")
    }
    assert options - _documented(command) == set(), command


SPHEROIDS = " ".join((ROOT / "docs" / "spheroids.md").read_text("utf-8").split())
COUNT_WORDS = {2: "Two", 3: "Three", 4: "Four", 5: "Five", 6: "Six"}


def test_the_spheroid_page_gives_the_outlines_constants():
    assert spheroid.HULL_SCALE == 1.0  # the ball's radius is the larger distance itself
    assert (
        "a ball whose radius is the larger of the nuclei's median equivalent diameter" in SPHEROIDS
    )
    # the hull's grid is the median diameter (HULL_SCALE times it) over POOL_STEPS per voxel
    assert spheroid.POOL_STEPS == 4
    assert "a grid about a quarter of the median nucleus diameter per voxel" in SPHEROIDS
    # `hull` pools to its resolution over POOL_STEPS, but never finer than the stack's own voxels
    mask = np.zeros((8, 8, 8), bool)
    mask[2:6, 2:6, 2:6] = True
    assert spheroid.hull(mask, (1.0, 1.0, 1.0), 2.0, resolution_um=8.0)[1] == (2, 2, 2)
    assert spheroid.hull(mask, (4.0, 4.0, 4.0), 2.0, resolution_um=8.0)[1] == (1, 1, 1)
    assert f"fewer than {spheroid.ENCLOSED_MIN:.0%} of the nuclei" in SPHEROIDS


def test_the_spheroid_page_gives_the_shell_and_band_counts():
    assert spheroid.SHELLS == 5 and spheroid.DEPTH_BANDS == 5
    shells = COUNT_WORDS[spheroid.SHELLS]
    assert (
        f"{shells} equal-width shells of it are numbered 1 (core) to {spheroid.SHELLS} (rim)"
        in SPHEROIDS
    )
    assert f"{COUNT_WORDS[spheroid.DEPTH_BANDS]} equal bands run from the top" in SPHEROIDS
    assert (
        f"the equal-width shells and the {COUNT_WORDS[spheroid.SHELLS].lower()} bins" in SPHEROIDS
    )
    # shell 1 is the core and the last the rim, band 1 the top
    assert list(spheroid._bins(np.array([0.0, 0.5, 1.0]), 1.0, spheroid.SHELLS)) == [1, 3, 5]
    assert (
        "density is its nuclei divided by its share of the spheroid's volume, per mm³" in SPHEROIDS
    )
    assert spheroid.UM3_PER_MM3 == 1e9


def _spheroid_columns() -> dict[str, list[str]]:
    """What `spheroid.geometry` gives for a few nuclei: its per-file, per-object and profile columns."""
    labels = np.zeros((16, 40, 40), int)
    for i, (z, y, x) in enumerate([(z, y, x) for z in (4, 10) for y in (10, 20, 30) for x in (10, 20, 30)], 1):  # fmt: skip
        labels[z - 2 : z + 2, y - 2 : y + 3, x - 2 : x + 3] = i
    meta = {"voxel_size_um": (1.0, 1.0, 1.0), "voxel_size_source": "z:file,y:file,x:file"}
    out = spheroid.geometry(labels, labels > 0, meta, (labels > 0).astype(float))
    return {
        "per_file.csv": [k for k in out if k.startswith("spheroid_") and k != spheroid.PROFILE],
        "objects.csv": list(out[spheroid.OBJECTS]),
        "spheroid_profile.csv": list(out[spheroid.PROFILE][0]),
    }


def test_the_spheroid_pages_columns_are_what_the_geometry_gives():
    rows = {
        m.group(1): m.group(2) for m in re.finditer(r"\| `([a-z_]+\.csv)` \| (.*?) \|", SPHEROIDS)
    }
    written = _spheroid_columns()
    assert set(rows) == set(written)
    for file, columns in written.items():
        shown = re.findall(r"`([a-z0-9_]+)`", rows[file])
        # the profile row names the two values its `profile` column takes
        if file == "spheroid_profile.csv":
            shown = [c for c in shown if c not in ("shell", "depth")]
        assert sorted(shown) == sorted(columns), file
    assert sorted(written["per_file.csv"]) == sorted(spheroid.PER_FILE)
    assert written["objects.csv"] == list(spheroid.PER_OBJECT)
