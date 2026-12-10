"""fluorostats.point_patterns against the benchmark producers' independent textbook
definitions (benchmarks/producers/common.py, which validate the tile Gini), on their own
regular, random and clustered example patterns; and quant2d --point-pattern."""

from __future__ import annotations

import sys
from pathlib import Path

import numpy as np
import pandas as pd
import pytest
import tifffile
from click.testing import CliRunner

from fluorostats import point_patterns
from fluorostats.cli import cli

sys.path.insert(0, str(Path(__file__).parents[1] / "benchmarks" / "producers"))
common = pytest.importorskip("common")


@pytest.mark.parametrize("kind", ["regular", "random", "clustered"])
def test_the_statistics_are_the_textbook_ones(kind):
    field = common.EXAMPLE_FIELD
    yx = common.example_patterns(np.random.default_rng(0))[kind]
    xy = yx[:, ::-1]
    ours = point_patterns.pattern_statistics(yx, (field, field), ripley_fraction=40 / field)
    assert ours["morisita_index"] == pytest.approx(common.morisita(xy, field))
    assert ours["quadrat_vmr"] == pytest.approx(common.quadrat_var(xy, field))
    assert ours["lacunarity"] == pytest.approx(common.lacunarity(xy, field, box=field // 8))
    assert ours["ripley_l_minus_r_um"] == pytest.approx(
        common.ripley_L_dev(xy, field * field, r=40)
    )
    assert ours["clark_evans_field"] == pytest.approx(
        common.clark_evans(xy, field * field, len(xy))
    )


def test_the_three_patterns_are_told_apart_and_a_lone_point_gives_nan():
    field = common.EXAMPLE_FIELD
    pats = common.example_patterns(np.random.default_rng(1))
    s = {k: point_patterns.pattern_statistics(v, (field, field)) for k, v in pats.items()}
    assert (
        s["regular"]["morisita_index"]
        < s["random"]["morisita_index"]
        < s["clustered"]["morisita_index"]
    )
    assert s["regular"]["clark_evans_field"] > 1 > s["clustered"]["clark_evans_field"]
    lone = point_patterns.pattern_statistics(np.array([[3.0, 4.0]]), (10, 10))
    assert all(np.isnan(v) for v in lone.values()) and set(lone) == set(point_patterns.COLUMNS)


def test_quant2d_point_pattern_adds_the_columns_of_the_counted_objects(tmp_path):
    (tmp_path / "in" / "A").mkdir(parents=True)
    img = np.zeros((64, 64), np.uint8)
    for y in range(8, 64, 16):
        for x in range(8, 64, 16):
            img[y - 2 : y + 3, x - 2 : x + 3] = 200  # a regular grid of 16 squares
    tifffile.imwrite(tmp_path / "in" / "A" / "s.tif", img)
    base = ["quant2d", "--input", str(tmp_path / "in"), "--no-auto-crop", "--min-size", "4"]
    res = CliRunner().invoke(cli, [*base, "--point-pattern", "--output", str(tmp_path / "o")])
    assert res.exit_code == 0, res.output
    row = pd.read_csv(tmp_path / "o" / "per_file.csv").iloc[0]
    assert row["n_objects"] == 16  # implies counting
    centres = np.array([(y, x) for y in range(8, 64, 16) for x in range(8, 64, 16)], float)
    ref = point_patterns.pattern_statistics(centres, (64, 64))
    for c in point_patterns.COLUMNS:
        assert row[c] == pytest.approx(ref[c])
    plain = CliRunner().invoke(cli, [*base, "--output", str(tmp_path / "p")])
    assert plain.exit_code == 0
    assert "morisita_index" not in pd.read_csv(tmp_path / "p" / "per_file.csv").columns


def test_the_tile_grid_is_one_constant():
    """The object and signal homogeneity tiles and the quadrats are `spatial.DEFAULT_TILES`."""
    import inspect

    from fluorostats import cli_objects, morphometry, objects, spatial

    def tiles(f):
        return inspect.signature(f).parameters["tiles"].default

    assert spatial.DEFAULT_TILES == 8
    assert tiles(objects.centroid_homogeneity) == spatial.DEFAULT_TILES
    assert tiles(morphometry.lateral_homogeneity) == spatial.DEFAULT_TILES
    assert point_patterns.QUADRATS == cli_objects.HOMOGENEITY_TILES == spatial.DEFAULT_TILES


def test_too_few_centres_for_a_pattern_give_nan():
    # M3: three centres gave Ripley's L - r = -r and Morisita 0: noise, not a pattern
    few = np.array([[10.0 * i, 10.0 * i] for i in range(point_patterns.MIN_POINTS - 1)])
    s = point_patterns.pattern_statistics(few, (100, 100))
    assert all(np.isnan(v) for v in s.values())
    enough = np.vstack([few, [[95.0, 5.0]]])
    assert all(
        np.isfinite(v) for v in point_patterns.pattern_statistics(enough, (100, 100)).values()
    )
