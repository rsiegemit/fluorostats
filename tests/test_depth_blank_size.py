"""A depth blank imaged at another (Y, X) size than a stack is used, not refused: only
its per-slice level is subtracted, so its size does not enter the result. The run
says so (a warning per stack, ``blank_size_differs`` in run_config.json).

The layout is a real depth run's: 100-slice primaries share their blank's size,
30-slice extra fields (``role: "aux"``) are imaged at twice the XY size and share the
same blank. The expected numbers are those of the driver before blanks were checked
for size (commit ca73409)."""

import json
import warnings

import numpy as np
import pandas as pd
import pytest
import tifffile

from depth_data import decay_stack, flat_stack
from fluorostats import depth_batch

NAN = float("nan")  # a 30-µm extra field is too short to fit λ = 40 µm

# (group, λ µm) of the synthetic conditions
GROUPS = (("Glass", 40.0), ("Hollow", 80.0))


def _stack(path, lam, n_z, yx, seed, bg=5.0, i0=150.0):
    """A stack whose slices decay as i0*exp(-z/lam)+bg, with seeded pixel noise."""
    z = np.arange(n_z, dtype=np.float64)[:, None, None]
    noise = np.random.default_rng(seed).normal(0.0, 2.0, (n_z, yx, yx))
    tifffile.imwrite(path, (i0 * np.exp(-z / lam) + bg + noise).astype(np.float32))


def injection_layout(folder):
    """Write the stacks and a manifest: per condition a 100-slice 8 × 8 blank, three
    100-slice 8 × 8 primaries and two 30-slice 16 × 16 extra fields."""
    groups, seed = [], 0
    for name, lam in GROUPS:
        blank = folder / f"{name} blank.tif"
        tifffile.imwrite(blank, np.full((100, 8, 8), 5.0, np.float32))
        stacks = []
        for i in range(3):
            seed += 1
            _stack(folder / f"{name} deep {i}.tif", lam, 100, 8, seed)
            stacks.append(
                {"label": f"{name} deep {i}", "path": str(folder / f"{name} deep {i}.tif")}
            )
        for i in range(2):
            seed += 1
            _stack(folder / f"{name} short {i}.tif", lam, 30, 16, seed)
            stacks.append(
                {
                    "label": f"{name} short {i}",
                    "path": str(folder / f"{name} short {i}.tif"),
                    "role": "aux",
                }
            )
        groups.append({"name": name, "background": str(blank), "stacks": stacks})
    m = {"n_surface": 3, "auc_windows_um": [[0, 10], [0, 29], "full"], "groups": groups}
    m["output_dir"] = str(folder / "out")
    path = folder / "manifest.json"
    path.write_text(json.dumps(m))
    return path


# auc_per_stack.csv as an earlier version wrote it: (stack, lambda_um, auc_normalized_0_10um,
# auc_normalized_0_29um, auc_normalized_full)
EXPECTED_STACKS = {
    "Glass deep 0": [40.0316, 9.07246, 21.1557, 37.5815],
    "Glass deep 1": [40.0765, 9.06425, 21.1262, 37.5693],
    "Glass deep 2": [39.9651, 9.07366, 21.1431, 37.5321],
    "Glass short 0": [NAN, 9.06998, 21.1513, 21.1513],
    "Glass short 1": [NAN, 9.07425, 21.1552, 21.1552],
    "Hollow deep 0": [80.0342, 9.50681, 24.6181, 57.474],
    "Hollow deep 1": [80.0831, 9.52431, 24.6683, 57.61],
    "Hollow deep 2": [80.0323, 9.51931, 24.621, 57.4968],
    "Hollow short 0": [NAN, 9.51803, 24.6254, 24.6254],
    "Hollow short 1": [NAN, 9.52607, 24.6543, 24.6543],
}

# contrasts.csv as an earlier version wrote it: (metric, p_value)
EXPECTED_P = {
    ("auc_normalized", "0_10um"): 0.1,
    ("auc_normalized", "0_29um"): 0.1,
    ("auc_normalized", "full"): 0.1,
    ("lambda_um", ""): 0.1,  # λ is not windowed
}


def _run(path, out):
    with warnings.catch_warnings(record=True) as caught:
        warnings.simplefilter("always")
        d = depth_batch.run(path, output_override=str(out))
    return d, [str(w.message) for w in caught if issubclass(w.category, RuntimeWarning)]


def test_a_blank_of_another_xy_size_is_used_and_disclosed(tmp_path):
    out, said = _run(injection_layout(tmp_path), tmp_path / "run")
    sized = [s for s in said if "pixels but its blank" in s]
    assert len(sized) == 4  # one per extra field, none for a primary
    # named by condition, stack label and file, and the blank's file: never a bare file name
    assert sized[0].startswith(
        "condition 'Glass': stack 'Glass short 0' (Glass short 0.tif) is 16 × 16 pixels "
        "but its blank Glass blank.tif is 8 × 8;"
    )
    record = json.loads((out / "run_config.json").read_text())
    assert record["blank_size_differs"] == [
        {"group": g, "stack": f"{g} short {i}", "stack_yx": [16, 16], "blank_yx": [8, 8]}
        for g, _ in GROUPS
        for i in range(2)
    ]


def test_the_injection_layout_gives_the_numbers_it_gave_before_blanks_were_sized(tmp_path):
    out, _ = _run(injection_layout(tmp_path), tmp_path / "run")
    per = pd.read_csv(out / "auc_per_stack.csv").set_index("stack")
    cols = ["lambda_um", "auc_normalized_0_10um", "auc_normalized_0_29um", "auc_normalized_full"]
    for stack, values in EXPECTED_STACKS.items():
        assert per.loc[stack, cols].to_numpy(float) == pytest.approx(
            values, rel=1e-9, nan_ok=True
        ), stack
    tests = pd.read_csv(out / "contrasts.csv")
    got = dict(zip(zip(tests["metric"], tests["window"].fillna("")), tests["p"]))
    assert got == pytest.approx(EXPECTED_P, rel=1e-9)
    assert per.index.tolist() == list(EXPECTED_STACKS)


def test_a_blank_of_its_stacks_size_is_not_listed(tmp_path):
    flat_stack(tmp_path / "blank.tif", value=5.0)
    decay_stack(tmp_path / "s0.tif")
    m = {"n_surface": 2, "auc_windows_um": ["full"], "output_dir": str(tmp_path / "out")}
    m["groups"] = [
        {
            "name": "A",
            "background": str(tmp_path / "blank.tif"),
            "stacks": [{"label": "s0", "path": str(tmp_path / "s0.tif")}],
        }
    ]
    (tmp_path / "m.json").write_text(json.dumps(m))
    out, said = _run(tmp_path / "m.json", tmp_path / "run")
    assert not [s for s in said if "pixels but its blank" in s]
    assert json.loads((out / "run_config.json").read_text())["blank_size_differs"] == []


def test_replicate_blanks_of_another_size_are_all_named(tmp_path):
    for name in ("b1", "b2"):
        flat_stack(tmp_path / f"{name}.tif", value=5.0, yx=6)
    decay_stack(tmp_path / "s0.tif")
    blanks = [str(tmp_path / "b1.tif"), str(tmp_path / "b2.tif")]
    m = {"n_surface": 2, "auc_windows_um": ["full"], "output_dir": str(tmp_path / "out")}
    m["groups"] = [
        {
            "name": "A",
            "background": blanks,
            "stacks": [{"label": "s0", "path": str(tmp_path / "s0.tif")}],
        }
    ]
    (tmp_path / "m.json").write_text(json.dumps(m))
    _, said = _run(tmp_path / "m.json", tmp_path / "run")
    (sized,) = [s for s in said if "pixels but its blank" in s]
    assert "stack 's0' (s0.tif) is 8 × 8 pixels but its blank b1.tif, b2.tif is 6 × 6" in sized
