"""Group aggregation and the depth batch's CSV tables (fluorostats.depth_tables)."""

import numpy as np

from fluorostats import depth
from fluorostats.depth_tables import _common_grid, aggregate_group, write_group_summary_csv


# ---------------------------------------------------------------------------
# _common_grid — single-slice stack guard
# ---------------------------------------------------------------------------


def test_common_grid_single_slice_stack():
    """A stack with only 1 slice gives depth_um of size 1; np.diff -> []; guard fires."""
    # Simulate a 1-slice profile (depth_um has 1 element)
    single = {
        "depth_um": np.array([0.0]),
        "bg_subtracted": np.array([5.0]),
        "normalized": np.array([1.0]),
        "max_depth_um": 0.0,
    }
    multi = {
        "depth_um": np.array([0.0, 2.0, 4.0]),
        "bg_subtracted": np.array([5.0, 4.0, 3.0]),
        "normalized": np.array([1.0, 0.8, 0.6]),
        "max_depth_um": 4.0,
    }
    # The single-slice member has no step; the grid uses the other's 2 µm step and
    # stops at the shallowest stack (0 µm).
    np.testing.assert_array_equal(_common_grid([single, multi]), [0.0])
    np.testing.assert_array_equal(_common_grid([multi]), [0.0, 2.0, 4.0])
    np.testing.assert_array_equal(_common_grid([single]), [0.0])  # no steps at all -> 1 µm


# ---------------------------------------------------------------------------
# write_group_summary_csv — agg is None branch
# ---------------------------------------------------------------------------


def test_write_group_summary_csv_skips_none_agg(tmp_path):
    """Groups with agg=None are silently skipped."""
    out = tmp_path / "summary.csv"
    aggregates = {"A": None, "B": None}
    write_group_summary_csv(out, aggregates)
    assert out.exists()
    content = out.read_text()
    # Only the header row, no data rows
    lines = [line for line in content.splitlines() if line.strip()]
    assert len(lines) == 1  # header only


# ---------------------------------------------------------------------------
# aggregate_group — no primary stacks returns None
# ---------------------------------------------------------------------------


def test_aggregate_group_empty_returns_none():
    assert aggregate_group([]) is None


def test_aggregate_group_single_stack_has_no_spread():
    """One primary stack has no measured spread: curve SEMs and λ SEM are NaN, not 0."""
    z = np.arange(0.0, 10.0)
    fit = depth.PenetrationFit(
        lambda_um=5.0, I0=1.0, offset=None, r_squared=0.99, rmse=0.0, n_points=z.size, fit_ok=True
    )
    agg = aggregate_group(
        [
            {
                "depth_um": z,
                "max_depth_um": 9.0,
                "bg_subtracted": np.exp(-z / 5),
                "normalized": np.exp(-z / 5),
                "fit": fit,
            }
        ]
    )
    assert np.isnan(agg["sub_sem"]).all() and np.isnan(agg["norm_sem"]).all()
    assert agg["lambda_mean_um"] == 5.0 and np.isnan(agg["lambda_sem_um"])


def test_common_grid_never_extends_past_the_shallowest_stack():
    # Regression: the point count was rounded, so a shallowest depth that is not a
    # whole number of steps put a grid point past it (np.interp then held the last
    # value: extrapolation the docstring ruled out).
    def prof(n, step):
        z = np.arange(n) * step
        return {"depth_um": z, "max_depth_um": float(z[-1])}

    short = {"depth_um": np.linspace(0, 38, 11), "max_depth_um": 38.0}  # 3.8 µm steps
    grid = _common_grid([prof(16, 4.0), prof(16, 4.0), short])  # median step 4 µm
    np.testing.assert_array_equal(grid, np.arange(10) * 4.0)  # 0-36 µm, not 0-40
    # a whole number of steps keeps its last point despite float rounding
    np.testing.assert_allclose(_common_grid([prof(11, 0.3)])[-1], 3.0)
    assert len(_common_grid([prof(11, 0.3)])) == 11
