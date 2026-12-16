"""Every batch driver with several worker processes: the same tables as with one, one
progress line per stack, warnings and errors passed on, the count recorded."""

from __future__ import annotations

import json

import matplotlib
import numpy as np
import pandas as pd
import pytest
import tifffile
from click.testing import CliRunner

from cli_data import blob_2d, blob_3d, make_dataset
from fluorostats import depth_batch, domains_batch, viability_batch
from fluorostats.cli import cli


def _same_csvs(a, b):
    names = sorted(p.relative_to(a) for p in a.rglob("*.csv"))
    assert names and names == sorted(p.relative_to(b) for p in b.rglob("*.csv"))
    for n in names:
        assert (a / n).read_bytes() == (b / n).read_bytes(), n


def _workers_recorded(out):
    return json.loads((out / "run_config.json").read_text())["workers"]


def _decay(path, lam, n_z=20, i0=200.0):
    z = np.arange(n_z)[:, None, None]
    vol = np.broadcast_to((i0 * np.exp(-z / lam) + 10.0).astype(np.float32), (n_z, 8, 8))
    tifffile.imwrite(path, np.ascontiguousarray(vol))


def _depth_manifest(tmp_path, short_stack=False):
    blank = tmp_path / "blank.tif"
    _decay(blank, lam=1e9, i0=0.0)
    groups = []
    for gname, lam in [("fast", 8.0), ("slow", 40.0)]:
        stacks = []
        for i in range(2):
            p = tmp_path / f"{gname}_{i}.tif"
            _decay(p, lam, n_z=1 if short_stack and gname == "slow" else 20)
            stacks.append({"label": f"{gname} {i}", "path": str(p)})
        groups.append({"name": gname, "background": str(blank), "stacks": stacks})
    m = {"auc_windows_um": [[0, 10], "full"], "groups": groups}
    mpath = tmp_path / "manifest.json"
    mpath.write_text(json.dumps(m))
    return mpath


def test_depth_workers_write_identical_tables_and_pass_on_warnings(tmp_path, capsys):
    mpath = _depth_manifest(tmp_path)
    with pytest.warns(RuntimeWarning, match="no z/y/x calibration"):
        one = depth_batch.run(mpath, str(tmp_path / "one"))
    capsys.readouterr()
    with pytest.warns(RuntimeWarning, match="fast_1.tif.*no z/y/x calibration"):
        two = depth_batch.run(mpath, str(tmp_path / "two"), workers=2)
    lines = capsys.readouterr().out.splitlines()[:4]  # one line per stack, as each ends
    assert sorted(lines) == [f"  [{g}/primary] {g} {i}" for g in ("fast", "slow") for i in (0, 1)]
    _same_csvs(one, two)
    assert (_workers_recorded(one), _workers_recorded(two)) == (1, 2)


def test_depth_workers_skip_the_stacks_one_process_skips(tmp_path):
    """Stacks that cannot be analysed are skipped alike in one process or several: the
    same tables for the rest, the same failures.csv, the same error naming them."""
    mpath = _depth_manifest(tmp_path, short_stack=True)
    for workers in (1, 2):
        out = tmp_path / f"out{workers}"
        with pytest.raises(ValueError, match="2 of 4 file\\(s\\) could not be measured") as e:
            depth_batch.run(mpath, str(out), workers=workers)
        assert "\n  slow/slow_0.tif: a single 2D plane, not a z-stack" in str(e.value)
    _same_csvs(tmp_path / "out1", tmp_path / "out2")
    assert (tmp_path / "out1" / "failures.csv").read_text() == (
        tmp_path / "out2" / "failures.csv"
    ).read_text()


def _viability_manifest(tmp_path):
    rng = np.random.default_rng(0)
    groups = []
    for g in ("a", "b"):
        stacks = []
        for i in range(2):
            vol = rng.normal(30, 5, (2, 3, 48, 48)).astype(np.float32)
            vol[:, 1, 10 + 5 * i : 20 + 5 * i, 10:20] += 3000.0
            p = tmp_path / f"{g}{i}.npy"
            np.save(p, vol)
            stacks.append({"label": f"{g}{i}", "path": str(p)})
        groups.append({"name": g, "stacks": stacks})
    m = {"live_channel": 0, "dead_channel": 1, "seg": {"min_size": 5}, "groups": groups}
    mpath = tmp_path / "manifest.json"
    mpath.write_text(json.dumps(m))
    return mpath


def test_viability_workers_write_identical_tables(tmp_path, capsys):
    mpath = _viability_manifest(tmp_path)
    one = viability_batch.run(mpath, str(tmp_path / "one"))
    capsys.readouterr()
    two = viability_batch.run(mpath, str(tmp_path / "two"), workers=2)
    assert capsys.readouterr().out.count("  [b] ") == 2
    _same_csvs(one, two)
    assert (_workers_recorded(one), _workers_recorded(two)) == (1, 2)


def _domains_stack(path, seed, sphere):
    shape, z_um, xy_um = (12, 64, 64), 4.8, 2.5
    rng = np.random.default_rng(seed)
    z, y, x = np.indices(shape).astype(float)
    vol = 1000.0 * np.exp(-z * z_um / 150.0) * (1.0 + 0.04 * rng.standard_normal(shape))
    if sphere:
        vol[(z * z_um - 25) ** 2 + (y * xy_um - 80) ** 2 + (x * xy_um - 80) ** 2 <= 400] *= 2.5
    tifffile.imwrite(
        path,
        np.ascontiguousarray(vol[:, None]).astype(np.float32),
        imagej=True,
        resolution=(1 / xy_um, 1 / xy_um),
        metadata={"spacing": z_um, "unit": "um", "axes": "ZCYX"},
    )
    return str(path)


def _domains_manifest(tmp_path, **extra):
    stacks = [
        {"label": f"s{i}", "path": _domains_stack(tmp_path / f"s{i}.tif", i, i % 2)}
        for i in range(3)
    ]
    m = {"params": {"background_sigma_um": 60.0}, "groups": [{"name": "g", "stacks": stacks}]}
    mpath = tmp_path / "m.json"
    mpath.write_text(json.dumps({**m, **extra}))
    return mpath


def test_domains_workers_write_identical_tables_and_figures(tmp_path, capsys):
    mpath = _domains_manifest(tmp_path, figures=False)
    plain = domains_batch.run(mpath, str(tmp_path / "plain"))
    mpath = _domains_manifest(tmp_path)
    with matplotlib.rc_context():  # the rcParams of a fresh process, as a worker has
        matplotlib.rc_file_defaults()  # (earlier tests' figure themes would change the pixels)
        one = domains_batch.run(mpath, str(tmp_path / "one"))
    capsys.readouterr()
    two = domains_batch.run(mpath, str(tmp_path / "two"), workers=2)
    assert capsys.readouterr().out.count("  [g/primary] ") == 3
    _same_csvs(plain, two)  # drawing the figures changes no table
    _same_csvs(one, two)
    figures = sorted(p.name for p in (two / "figures").iterdir())
    assert figures == [f"s{i}_{kind}.png" for i in range(3) for kind in ("3d", "qc")]
    assert not (plain / "figures").exists()
    for name in figures:  # drawn in a worker or here: the same pixels, byte for byte
        assert (one / "figures" / name).read_bytes() == (two / "figures" / name).read_bytes()
    assert (_workers_recorded(one), _workers_recorded(two)) == (1, 2)


def test_domains_workers_raise_the_error_one_process_raises_with_figures(tmp_path):
    (tmp_path / "bad.tif").write_bytes(b"not an image")  # fails to load
    stacks = [
        {"label": "good", "path": _domains_stack(tmp_path / "good.tif", 0, True)},
        {"label": "bad", "path": str(tmp_path / "bad.tif")},
    ]
    mpath = tmp_path / "m.json"
    mpath.write_text(json.dumps({"groups": [{"name": "g", "stacks": stacks}]}))
    for workers in (1, 2):
        with pytest.raises(ValueError, match="not a TIFF file"):
            domains_batch.run(mpath, str(tmp_path / f"out{workers}"), workers=workers)


@pytest.mark.parametrize("cmd, maker", [("quant2d", blob_2d), ("quant3d", blob_3d)])
def test_quant_workers_write_identical_tables_and_keep_failures(tmp_path, cmd, maker):
    make_dataset(tmp_path / "in", maker)
    (tmp_path / "in" / "Glass" / "s1.tif").write_bytes(b"not an image")  # fails to load
    base = [cmd, "--input", str(tmp_path / "in"), "--no-plots", "--no-overlays"]
    outs = {}
    for workers in ("1", "2"):
        out = tmp_path / f"out{workers}"
        res = CliRunner().invoke(cli, [*base, "--output", str(out), "--workers", workers])
        assert res.exit_code == 1 and "1 of 6 file(s) could not be measured" in res.output
        outs[workers] = out
    _same_csvs(outs["1"], outs["2"])
    per = pd.read_csv(outs["2"] / "per_file.csv")
    assert list(per["replicate"]) == [1, 2, 1, 2, 3]  # the failed file takes no number
    assert (_workers_recorded(outs["1"]), _workers_recorded(outs["2"])) == (1, 2)


def test_workers_option_takes_auto_or_a_positive_count(tmp_path):
    for bad in ("0", "two", "-1"):
        res = CliRunner().invoke(cli, ["depth", str(_depth_manifest(tmp_path)), "--workers", bad])
        assert res.exit_code == 2 and "must be a positive integer or 'auto'" in res.output
    mpath = _depth_manifest(tmp_path)
    res = CliRunner().invoke(cli, ["depth", str(mpath), "--output", str(tmp_path / "o")])
    assert res.exit_code == 0, res.output
    assert 1 <= _workers_recorded(tmp_path / "o") <= 4  # auto: at most one per stack


def test_a_depth_run_records_that_it_chose_its_stacks_at_once(tmp_path):
    groups = []
    for g, lam in (("A", 4.0), ("B", 8.0)):
        (tmp_path / g).mkdir()
        for i in range(2):
            _decay(tmp_path / g / f"s{i}.tif", lam + i, n_z=12)
        stacks = [{"label": f"{g}{i}", "path": str(tmp_path / g / f"s{i}.tif")} for i in range(2)]
        groups.append({"name": g, "stacks": stacks})
    mpath = tmp_path / "m.json"
    mpath.write_text(json.dumps({"n_surface": 2, "groups": groups}))
    for workers, out in (("auto", "chosen"), (1, "given")):
        depth_batch.run(mpath, output_override=str(tmp_path / out), workers=workers)
    chosen = json.loads((tmp_path / "chosen" / "run_config.json").read_text())
    given = json.loads((tmp_path / "given" / "run_config.json").read_text())
    assert chosen["workers_auto"] is True and chosen["workers"] >= 1
    assert given["workers_auto"] is False and given["workers"] == 1


def test_a_folder_run_records_that_it_chose_its_images_at_once(tmp_path):
    make_dataset(tmp_path / "in", blob_2d)
    records = {}
    for name, extra in (("auto", []), ("one", ["--workers", "1"])):
        out = tmp_path / name
        args = ["quant2d", "--input", str(tmp_path / "in"), "--output", str(out), *extra]
        ran = CliRunner().invoke(cli, args)
        assert ran.exit_code == 0, ran.output
        records[name] = json.loads((out / "run_config.json").read_text())
    assert records["auto"]["workers_auto"] is True
    assert records["one"]["workers_auto"] is False and records["one"]["workers"] == 1
