"""Tests for fluorostats.report: the per-file / per-condition CSVs and run_config.json."""

import importlib.metadata
import json
import subprocess
from pathlib import Path

import numpy as np
import pandas as pd
import pytest

import fluorostats
from fluorostats import report


def _rows():
    return [
        {
            "file": f"{c}{i}.tif",
            "condition": c,
            "replicate": i,
            "area_fraction": v,
            "n_components": n,
        }
        for c, vals in (("a", [(0.1, 2), (0.3, 4), (0.5, 9)]), ("b", [(0.2, 1), (np.nan, 3)]))
        for i, (v, n) in enumerate(vals, 1)
    ]


def test_per_file_csv_has_the_mode_columns_in_order(tmp_path):
    df = report.write_per_file_csv(_rows(), tmp_path / "sub" / "pf.csv", mode="2d")
    on_disk = pd.read_csv(tmp_path / "sub" / "pf.csv")
    assert list(df.columns) == list(on_disk.columns)
    assert list(df.columns[:3]) == ["file", "condition", "replicate"]
    assert list(df.columns).index("area_fraction") < list(df.columns).index("n_components")
    assert df["coverage_tile_cv"].isna().all()  # absent metric -> blank column
    df3 = report.write_per_file_csv(_rows(), tmp_path / "pf3.csv", mode="3d")
    assert "volume_fraction" in df3.columns and "area_fraction" not in df3.columns


def test_per_condition_csv_has_the_areas_in_um2_of_a_calibrated_run(tmp_path):
    # r29 real-data N4: a calibrated 2D run's per-condition table had px² columns only, beside a per-file
    # table (and a board) in µm²; a run with no pixel size has no µm² column anywhere
    rows = [
        {
            **r,
            "mean_cluster_area_px": 100.0 * i,
            "mean_cluster_area_um2": 91.4 * i,
            "voxel_size_source": "y:file,x:file",
        }
        for i, r in enumerate(_rows(), 1)
    ]
    df = report.write_per_file_csv(rows, tmp_path / "pf.csv", mode="2d")
    out = report.write_per_condition_csv(df, tmp_path / "pc.csv", mode="2d")
    summary = out.set_index("condition")
    assert summary.loc["a", "mean_cluster_area_um2_mean"] == pytest.approx(91.4 * 2)
    assert summary.loc["a", "mean_cluster_area_px_mean"] == pytest.approx(200.0)
    bare = [{**r, "voxel_size_source": "y:default,x:default"} for r in rows]
    df = report.write_per_file_csv(bare, tmp_path / "pf2.csv", mode="2d")
    assert not any(
        "um2" in c for c in report.write_per_condition_csv(df, tmp_path / "pc2.csv", "2d")
    )


def test_per_condition_csv_count_mean_std_median(tmp_path):
    df = report.write_per_file_csv(_rows(), tmp_path / "pf.csv", mode="2d")
    summary = report.write_per_condition_csv(df, tmp_path / "pc.csv", mode="2d")
    a = summary.set_index("condition").loc["a"]
    assert a["area_fraction_count"] == 3
    assert a["area_fraction_mean"] == pytest.approx(0.3)
    assert a["area_fraction_std"] == pytest.approx(0.2)  # sample SD (ddof=1)
    assert a["area_fraction_median"] == pytest.approx(0.3)
    assert a["n_components_median"] == 4
    b = summary.set_index("condition").loc["b"]
    assert b["area_fraction_count"] == 1  # NaN is not counted
    assert np.isnan(b["area_fraction_std"])
    pd.testing.assert_frame_equal(summary, pd.read_csv(tmp_path / "pc.csv"), check_dtype=False)
    # metrics absent from the table are left out rather than reported as empty
    assert not any(c.startswith("volume_fraction") for c in summary.columns)


@pytest.mark.parametrize("writer", ["write_per_file_csv", "write_per_condition_csv"])
def test_unknown_mode_is_refused(tmp_path, writer):
    # Regression: any mode other than "3d" (e.g. a typo "3D") silently gave 2D columns.
    arg = _rows() if writer == "write_per_file_csv" else pd.DataFrame(_rows())
    with pytest.raises(ValueError, match="Unknown report mode '3D'"):
        getattr(report, writer)(arg, tmp_path / "x.csv", mode="3D")
    assert not (tmp_path / "x.csv").exists()


def test_environment_records_versions_and_readers():
    env = report.environment()
    assert env["packages"]["numpy"] == np.__version__
    assert env["packages"]["pandas"] == pd.__version__
    assert set(env["optional_readers"]) == set(report.OPTIONAL_READERS)
    assert all(isinstance(v, bool) for v in env["optional_readers"].values())
    assert env["python"].count(".") == 2


def test_environment_records_none_for_an_uninstalled_package(monkeypatch):
    real = importlib.metadata.version

    def version(name):
        if name == "skan":
            raise importlib.metadata.PackageNotFoundError(name)
        return real(name)

    monkeypatch.setattr(importlib.metadata, "version", version)
    env = report.environment()
    assert env["packages"]["skan"] is None
    assert env["packages"]["numpy"] == np.__version__


def test_environment_records_the_code_that_ran_not_the_installed_dist(monkeypatch):
    # Regression: the fluorostats version came from the installed distribution, so a
    # run from a source checkout over an old install recorded the old version.
    real = importlib.metadata.version
    monkeypatch.setattr(
        importlib.metadata, "version", lambda n: "0.1.0" if n == "fluorostats" else real(n)
    )
    env = report.environment()
    assert env["packages"]["fluorostats"] == fluorostats.__version__
    # From a git checkout the commit is its HEAD; from an archive or an installed
    # package (no git, or the package not tracked) it is None (M7: the suite ran
    # only inside a checkout).
    commit = env["fluorostats_commit"]
    assert (commit and commit.removesuffix("-dirty")) == _tracked_head(Path(report.__file__).parent)


def _tracked_head(package_dir: Path) -> str | None:
    """Short HEAD of the git checkout that tracks ``package_dir``; None when none does."""
    try:
        for args in (
            ["ls-files", "--error-unmatch", "__init__.py"],
            ["rev-parse", "--short", "HEAD"],
        ):
            run = subprocess.run(["git", *args], cwd=package_dir, capture_output=True, text=True)
            if run.returncode:
                return None
    except OSError:  # no git on this machine
        return None
    return run.stdout.strip()


def test_write_run_config_keeps_scalars_and_paths_and_nested(tmp_path):
    params = {
        "input_dir": Path("/data/in"),
        "sigma": 1.5,
        "n": 3,
        "flag": True,
        "channel": None,
        "name": "x",
        "files": [Path("a")],
        "obj": object(),
    }
    path = report.write_run_config(tmp_path, params, nested={"window": (0, 20), "p": Path("q")})
    assert path == tmp_path / "run_config.json"
    cfg = json.loads(path.read_text())
    assert {k: cfg[k] for k in ("input_dir", "sigma", "n", "flag", "channel", "name")} == {
        "input_dir": "/data/in",
        "sigma": 1.5,
        "n": 3,
        "flag": True,
        "channel": None,
        "name": "x",
    }
    assert "files" not in cfg and "obj" not in cfg  # non-scalars dropped
    assert cfg["window"] == [0, 20] and cfg["p"] == "q"  # nested kept, str fallback
    assert cfg["_environment"] == json.loads(json.dumps(report.environment()))


def test_write_run_config_records_the_tool_first(tmp_path):
    cfg = json.loads(report.write_run_config(tmp_path, {"a": 1}, tool="depth").read_text())
    assert next(iter(cfg)) == "tool" and cfg["tool"] == "depth"


def test_a_run_that_left_a_stack_out_records_itself_incomplete(tmp_path):
    done = json.loads(report.write_run_config(tmp_path, {}, {"failures": []}, "depth").read_text())
    assert done["status"] == "complete"
    failed = {"failures": [{"file": "a.tif", "error": "x"}]}
    cfg = json.loads(report.write_run_config(tmp_path, {}, failed, "depth").read_text())
    assert cfg["status"] == "incomplete" and cfg["failures"] == failed["failures"]
    # a run without the stacks an earlier one could not measure: said after it ran
    assert report.record_skipped(tmp_path, ["/d/b.tif"])
    cfg = json.loads((tmp_path / "run_config.json").read_text())
    assert cfg["status"] == "incomplete" and cfg["skipped"] == ["/d/b.tif"]
    assert cfg["tool"] == "depth"  # everything else kept
    assert not report.record_skipped(tmp_path / "none", ["/d/b.tif"])
    assert not report.record_skipped(tmp_path, [])


def test_a_run_records_the_depth_its_windows_were_fitted_to(tmp_path):
    report.write_run_config(tmp_path, {}, tool="depth")
    assert report.record_windows_fitted(tmp_path, 182)
    cfg = json.loads((tmp_path / "run_config.json").read_text())
    assert cfg["auc_windows_fitted_to_um"] == 182.0 and cfg["tool"] == "depth"
    assert not report.record_windows_fitted(tmp_path, None)
    assert not report.record_windows_fitted(tmp_path / "none", 182)


def test_a_run_records_why_each_stack_was_left_out(tmp_path):
    report.write_run_config(tmp_path, {}, tool="viability")
    why = {"/d/b.tif": "no live or dead dye", "/d/c.tif": "left out by you"}
    assert report.record_left_out_why(tmp_path, why)
    cfg = json.loads((tmp_path / "run_config.json").read_text())
    assert cfg["left_out_why"] == why and cfg["tool"] == "viability"
    assert cfg["status"] == "complete"  # a choice, not a stack it could not measure
    assert not report.record_left_out_why(tmp_path, {})
    assert not report.record_left_out_why(tmp_path / "none", why)


def test_a_file_left_out_by_the_run_and_by_the_user_is_recorded_once(tmp_path):
    """r29 app-real N1: an empty file the run left out by itself and the experiment left out
    (``left_out_why``, ``skipped``) is in the record once, as the experiment says it."""
    gone, other = tmp_path / "A" / "zero.tif", tmp_path / "B" / "preview.png"
    auto = [{"file": str(gone), "why": "empty"}, {"file": str(other), "why": "preview"}]
    report.write_run_config(tmp_path, {}, {"left_out_auto": auto}, "quant3d")
    assert report.record_skipped(tmp_path, [str(gone)])
    assert report.record_left_out_why(
        tmp_path, {str(gone): "could not be read: the file is empty (0 bytes)"}
    )
    cfg = json.loads((tmp_path / "run_config.json").read_text())
    assert cfg["left_out_auto"] == [
        {"file": str(other), "why": "preview"}
    ]  # the preview is still the run's
    assert cfg["skipped"] == [str(gone)] and list(cfg["left_out_why"]) == [str(gone)]
    # nothing left for the run to say by itself: no empty list
    report.record_left_out_why(tmp_path, {str(other): "left out by you"})
    assert "left_out_auto" not in json.loads((tmp_path / "run_config.json").read_text())


def _record(folder, **cfg):
    (folder / "run_config.json").write_text(json.dumps(cfg))


def test_claim_output_dir_removes_an_earlier_run_of_the_same_tool(tmp_path):
    _record(tmp_path, tool="depth")
    owned = [tmp_path / "a.csv", tmp_path / "b.png", tmp_path / "run_config.json"]
    owned[0].write_text("old")
    (tmp_path / "mine.txt").write_text("user")
    assert report.claim_output_dir(tmp_path, "depth", owned) == sorted(owned[::2])
    assert not owned[0].exists() and (tmp_path / "mine.txt").exists()
    marker = {"tool": "depth", "status": "incomplete"}  # M3: the folder stays the tool's
    assert json.loads((tmp_path / "run_config.json").read_text()) == marker
    new = tmp_path / "new"
    assert report.claim_output_dir(new, "depth", [new / p.name for p in owned]) == []
    assert not new.exists()  # created by the run's first write, not here


def test_mark_output_dir_creates_the_folder_and_the_record_completes_it(tmp_path):
    out = tmp_path / "a" / "out"
    report.mark_output_dir(out, "quant2d")
    marker = {"tool": "quant2d", "status": "incomplete"}
    assert json.loads((out / "run_config.json").read_text()) == marker
    cfg = json.loads(report.write_run_config(out, {"x": 1}, tool="quant2d").read_text())
    assert list(cfg)[:2] == ["tool", "status"] and cfg["status"] == "complete"


@pytest.mark.parametrize(
    "record, expected",
    [
        ({"tool": "viability"}, "written by fluorostats viability"),
        ({"_environment": {}}, "an earlier fluorostats version .* --overwrite once"),
    ],
)
def test_claim_output_dir_refuses_a_folder_another_run_wrote(tmp_path, record, expected):
    # Regression (M1): a depth run deleted and overwrote another tool's (or a
    # pre-record run's) outputs and left one run_config naming only itself.
    _record(tmp_path, **record)
    (tmp_path / "contrasts.csv").write_text("theirs")
    owned = [tmp_path / "contrasts.csv", tmp_path / "run_config.json"]
    with pytest.raises(ValueError, match=expected):
        report.claim_output_dir(tmp_path, "depth", owned)
    assert (tmp_path / "contrasts.csv").read_text() == "theirs"


def test_claim_output_dir_refuses_owned_names_without_a_record(tmp_path):
    # Regression (M1): a user's contrasts.csv was replaced without notice.
    (tmp_path / "contrasts.csv").write_text("mine")
    owned = [tmp_path / "contrasts.csv", tmp_path / "x.csv", tmp_path / "run_config.json"]
    with pytest.raises(ValueError, match="holds contrasts.csv but no run_config.json"):
        report.claim_output_dir(tmp_path, "depth", owned)
    with pytest.warns(RuntimeWarning, match="replacing contrasts.csv, not written by"):
        assert report.claim_output_dir(tmp_path, "depth", owned, overwrite=True) == owned[:1]
    assert not (tmp_path / "contrasts.csv").exists()


@pytest.mark.parametrize("text", ["not json", "[1, 2]", '{"tool": 3}'])
def test_claim_output_dir_treats_an_unreadable_record_as_unrecorded(tmp_path, text):
    (tmp_path / "run_config.json").write_text(text)
    with pytest.raises(ValueError, match="an unrecorded run"):
        report.claim_output_dir(tmp_path, "depth", [tmp_path / "run_config.json"])


@pytest.mark.parametrize("overwrite", [False, True])
def test_claim_output_dir_refuses_a_folder_at_an_output_name(tmp_path, overwrite):
    # Regression (L6): a folder named like an output crashed with PermissionError.
    (tmp_path / "contrasts.csv").mkdir()
    owned = [tmp_path / "contrasts.csv", tmp_path / "run_config.json"]
    with pytest.raises(ValueError, match="contrasts.csv is a folder"):
        report.claim_output_dir(tmp_path, "depth", owned, overwrite=overwrite)
    assert (tmp_path / "contrasts.csv").is_dir()


def test_claim_output_dir_removes_a_symlink_at_an_output_name_not_its_target(tmp_path):
    # Regression (L7): a dangling symlink was kept, so the run wrote through it to a
    # file outside the output folder.
    out = tmp_path / "out"
    out.mkdir()
    _record(out, tool="depth")
    (tmp_path / "kept.csv").write_text("theirs")
    (out / "a.csv").symlink_to(tmp_path / "kept.csv")
    (out / "b.csv").symlink_to(tmp_path / "absent.csv")
    owned = [out / "a.csv", out / "b.csv", out / "run_config.json"]
    assert report.claim_output_dir(out, "depth", owned) == owned
    assert not any(p.is_symlink() for p in owned)
    assert (tmp_path / "kept.csv").read_text() == "theirs"
    assert not (tmp_path / "absent.csv").exists()


def test_claim_output_dir_names_files_relative_to_the_folder(tmp_path):
    # Regression (L8): same-named overlays in different subfolders were listed by
    # base name only, so they read as duplicates.
    owned = [tmp_path / c / "s0_overlay.png" for c in ("A", "B")]
    for p in owned:
        p.parent.mkdir()
        p.write_bytes(b"x")
    with pytest.raises(ValueError, match="holds A/s0_overlay.png, B/s0_overlay.png but no"):
        report.claim_output_dir(tmp_path, "quant2d", owned)
    with pytest.warns(RuntimeWarning, match="replacing A/s0_overlay.png, B/s0_overlay.png,"):
        report.claim_output_dir(tmp_path, "quant2d", owned, overwrite=True)


def test_group_mean_sem_csv_summarises_numeric_columns_per_group(tmp_path):
    rows = [
        {"group": "a", "stack": "a1", "name": "x", "v": 1.0, "n": 2},
        {"group": "a", "stack": "a2", "name": "y", "v": 3.0, "n": 4},
        {"group": "b", "stack": "b1", "name": "z", "v": 5.0, "n": 6},
    ]
    path = tmp_path / "summary.csv"
    report.write_group_mean_sem_csv(path, rows, ["a", "b", "empty"], ("group", "stack"))
    assert path.read_text().splitlines() == [
        "group,n,metric,mean,sem",
        "a,2,v,2,1",
        "a,2,n,3,1",
        "b,1,v,5,nan",
        "b,1,n,6,nan",
    ]
    report.write_group_mean_sem_csv(path, [], ["a"], ("group",))
    assert path.read_text().splitlines() == ["group,n,metric,mean,sem"]
    # a metric no row measured (NaN or None everywhere) has no rows of n = 0
    rows = [{"group": "a", "v": 1.0, "u": float("nan"), "w": None}]
    report.write_group_mean_sem_csv(path, rows, ["a"], ("group",))
    assert path.read_text().splitlines() == ["group,n,metric,mean,sem", "a,1,v,1,nan"]


def test_the_record_names_the_output_folder_written(tmp_path):
    nested = {"resolved": {"output_dir": "domains_out"}, "files_read": {"output_dir": "/r/o"}}
    cfg = json.loads(report.write_run_config(tmp_path, {}, nested, "domains").read_text())
    assert cfg["resolved"]["output_dir"] == "/r/o"
    plain = json.loads(report.write_run_config(tmp_path, {}, {"resolved": {}}).read_text())
    assert plain["resolved"] == {}


def test_the_stack_line_is_what_the_gui_counts(capsys):
    report.print_stack_line("Day 1/aux", "Day1 #2")
    out = capsys.readouterr().out
    assert out == "  [Day 1/aux] Day1 #2\n" and report.STACK_LINE.match(out)
    assert not report.STACK_LINE.match("Outputs written to out/")


def test_a_runs_folder_names_are_written_once():
    """The quant run's overlays/, plots/ and labels/ folders are `report`'s constants: no
    other library module names one as a string (a second copy would drift)."""
    import re

    from fluorostats.report import QUANT_OUTPUTS

    assert QUANT_OUTPUTS["comparisons"] == f"{report.PLOTS_DIR}/pvalues.csv"
    pkg = Path(fluorostats.__file__).parent
    names = "|".join((report.OVERLAYS_DIR, report.PLOTS_DIR, report.LABELS_DIR))
    literal = re.compile(rf"[\"']({names})[\"'/]")
    found = [
        f"{p.name}:{i}"
        for p in sorted(pkg.glob("*.py"))  # the library (the gui names an input kind "labels")
        # __init__ lists the plots module; ground_truth's "labels" is a file-name word
        if p.name not in ("report.py", "__init__.py", "ground_truth.py")
        for i, line in enumerate(p.read_text(encoding="utf-8").splitlines(), 1)
        if literal.search(line)
    ]
    assert found == []


def test_the_angles_left_unranked_are_the_dictionarys_circular_measures():
    """The interface never ranks or tests a `circular` measure (an angle), as the run
    leaves `_NOT_RANKED` untested: one set, kept equal here (r13 corr M-new1)."""
    table = json.loads(
        (Path(fluorostats.__file__).parent / "measures.json").read_text(encoding="utf-8")
    )["measures"]
    opt_in = {c for columns in report.OPTIONAL_METRICS.values() for c in columns}
    angles = {c for c in opt_in if table.get(c, {}).get("circular")}
    assert angles == {c for c in report._NOT_RANKED if not table.get(c, {}).get("bookkeeping")}
    assert not angles & set(report.SWITCHED_ON_TESTED)


def test_per_condition_averages_an_angle_on_the_circle(tmp_path):
    # r14 corr M-B: 179° and 1° are close axes; their arithmetic mean, 90°, is the other way
    df = pd.DataFrame(
        {
            "condition": ["a", "a", "b", "b", "b", "c"],
            "file": list("uvwxyz"),
            "volume_fraction": [0.1, 0.2, 0.3, 0.4, 0.5, 0.6],
            "object_mean_orientation_deg": [179.0, 1.0, 10.0, 20.0, np.nan, np.nan],
            "angular_dominant_deg": [350.0, 10.0, 90.0, 90.0, 90.0, 45.0],
        }
    )
    out = report.write_per_condition_csv(df, tmp_path / "per_condition.csv").set_index("condition")
    assert out.loc["a", "object_mean_orientation_deg_mean"] == pytest.approx(0.0, abs=1e-9)
    assert out.loc["a", "object_mean_orientation_deg_std"] == pytest.approx(1.0, abs=0.01)
    assert out.loc["b", "object_mean_orientation_deg_mean"] == pytest.approx(15.0)
    assert np.isnan(out.loc["c", "object_mean_orientation_deg_mean"])
    assert out.loc["a", "angular_dominant_deg_mean"] == pytest.approx(0.0, abs=1e-9)
    assert out.loc["b", "angular_dominant_deg_mean"] == pytest.approx(90.0)
    assert np.isnan(out.loc["c", "angular_dominant_deg_std"])  # one angle: no spread
    assert (
        out[["object_mean_orientation_deg_median", "angular_dominant_deg_median"]]
        .isna()
        .all()
        .all()
    )
    # every other measure as before
    assert out.loc["b", "volume_fraction_mean"] == pytest.approx(0.4)
    assert out.loc["b", "volume_fraction_median"] == pytest.approx(0.4)


def _failed(condition, file, why):
    return {"condition": condition, "file": file, "error": why}


def test_a_run_that_measured_no_stack_lists_each_stack_that_failed_for_its_own_reason():
    # the first stack's words alone were read as every stack's cause
    first = ValueError("a.tif: it is a mask")
    failures = [
        _failed("Ctrl", "a.tif", "it is a mask"),
        _failed("Drug", "b.tif", "it is too small"),
    ]
    said = str(report.all_failed(first, failures))
    assert said.startswith("a.tif: it is a mask. No stack could be measured:")
    assert said.endswith("\n  Ctrl/a.tif: it is a mask\n  Drug/b.tif: it is too small")


def test_a_run_that_measured_no_stack_says_one_cause_once_when_every_stack_has_it():
    failures = [_failed("Ctrl", "a.tif", "it is a mask"), _failed("Drug", "b.tif", "it is a mask")]
    said = str(report.all_failed(ValueError("a.tif: it is a mask"), failures))
    assert said.endswith("or remove them from the manifest.")
    assert "\n" not in said
