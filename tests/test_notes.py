"""Data unlike the usual (time-lapses, no pixel size, NaN, signed, saturated, flat, RGB,
JPEG copies): read, measured or refused with a reason, and said in the run's record."""

from __future__ import annotations

import contextlib
import json
import pickle
import warnings
from pathlib import Path

import numpy as np
import pytest
import tifffile
from click.testing import CliRunner
from PIL import Image

from fluorostats import cli_measure, cli_paths, depth, depth_batch, domains_batch, io, notes, qc
from fluorostats import preprocess, report
from fluorostats.cli import cli
from fluorostats.depth_contrasts import print_lambda_summary
from fluorostats.notes import DataNote


def _blobs(shape, seed=0, dtype=np.uint16):
    """Bright round-ish blobs on a dim noisy background."""
    rng = np.random.default_rng(seed)
    arr = rng.integers(10, 40, shape).astype(np.float64)
    zz = np.indices(shape)
    for _ in range(6):
        c = [rng.integers(0, n) for n in shape]
        d = sum((g - ci) ** 2 for g, ci in zip(zz, c))
        arr[d < 9] = 900
    return arr.astype(dtype)


# --- notes --------------------------------------------------------------------------


def test_a_note_names_its_file_and_is_recorded_once():
    with notes.recording():
        with notes.about(Path("/d/Day 1/s1.tif")):
            notes.note("s1.tif: no pixel size", "uncalibrated")
            notes.note("every voxel holds 0", "no_contrast")
            warnings.warn("a plain warning", RuntimeWarning)
        with notes.about(Path("s2.tif")):
            notes.note("every voxel holds 0", "no_contrast")
            notes.note("every voxel holds 0", "no_contrast")
        got = notes.recorded()
    assert got == [
        {"code": "uncalibrated", "text": "Day 1/s1.tif: no pixel size"},
        {"code": "no_contrast", "text": "Day 1/s1.tif: every voxel holds 0"},
        {"code": "no_contrast", "text": "s2.tif: every voxel holds 0"},
    ]
    assert notes.recorded() == []  # forgotten once the recording ends


def test_a_call_collects_its_own_notes_its_slice_threads_included_and_keeps_some_quiet():
    from fluorostats import parallel

    def slice_note(i):
        notes.note(f"slice {i} saturated", "saturated")
        return i

    parallel.set_thread_budget(4)
    try:
        with notes.collecting() as caught, notes.about(Path("/d/Gel/s1.tif")):
            assert parallel.map_slices(slice_note, [(i,) for i in range(4)]) == [0, 1, 2, 3]
            notes.warn("not about the data", RuntimeWarning)
            with notes.quiet("(.*: )?no .* calibration"):
                notes.note("s1.tif: no z calibration found", "uncalibrated")
                notes.note("kept", "nan")
            with notes.quiet():
                notes.warn("dropped")
    finally:
        parallel.set_thread_budget(None)
    texts = sorted(str(w.message) for w in caught)
    assert texts == sorted(
        [f"Gel/s1.tif: slice {i} saturated" for i in range(4)]
        + ["not about the data", "Gel/s1.tif: kept"]
    )
    assert all(w.filename.endswith(".py") and w.lineno > 0 for w in caught)
    with pytest.warns(DataNote, match="^outside"):  # no collector: shown as before
        notes.note("outside", "nan")


def test_a_note_survives_a_worker_process_and_an_error():
    back = pickle.loads(pickle.dumps(DataNote("x", "nan", {"channel": 2})))
    assert str(back) == "x" and back.code == "nan" and isinstance(back, RuntimeWarning)
    assert back.fields == {"channel": 2}
    with pytest.warns(DataNote, match="^a/b.tif: lost"):
        with pytest.raises(ValueError):
            with notes.about(Path("a/b.tif")):
                notes.note("lost", "nan")
                raise ValueError("after the note")


def test_the_run_record_holds_the_notes(tmp_path):
    with notes.recording():
        notes.note("a.tif: saturated", "saturated")
        # a number the note states is recorded as a field too, named for the file it is about
        with notes.about(Path("/d/Gel/b.tif")):
            notes.note("b.tif: cropped 40 %", "cropped", cropped_pct=40)
        report.write_run_config(tmp_path, {}, tool="quant3d")
    assert json.loads((tmp_path / "run_config.json").read_text())["notes"] == [
        {"code": "saturated", "text": "a.tif: saturated"},
        {"code": "cropped", "text": "Gel/b.tif: cropped 40 %", "cropped_pct": 40},
    ]
    report.write_run_config(tmp_path, {}, tool="quant3d")  # outside a run: none
    assert "notes" not in json.loads((tmp_path / "run_config.json").read_text())


def test_the_interface_reads_each_field_a_note_carries():
    # cycle lib #15 (SIN-2): Methods takes a note's numbers from its fields (the tests of each
    # note above hold the engine's side), so a renamed field is renamed in the interface too
    reader = (Path(__file__).parents[1] / "gui/src/lib/dataNotes.ts").read_text(encoding="utf-8")
    for field in ("cropped_pct", "common_depth_um", "channel", "size_um"):
        assert f".{field} " in reader or f".{field})" in reader, field


# --- reading ------------------------------------------------------------------------


def test_value_checks_say_saturated_nan_negative_and_flat(tmp_path):
    sat = np.zeros((6, 32, 32), np.uint8)
    sat[0, :4] = 255
    sat[1, 1] = 7
    tifffile.imwrite(tmp_path / "sat.tif", sat, imagej=True, metadata={"axes": "ZYX"})
    f = np.ones((4, 16, 16))
    f[0, 0, :] = np.nan
    f[1, 1, 1] = -3.5
    tifffile.imwrite(tmp_path / "nan.tif", f)
    tifffile.imwrite(tmp_path / "flat.tif", np.full((3, 16, 16), 9, np.uint16))
    tifffile.imwrite(tmp_path / "empty.tif", np.full((3, 16, 16), np.nan))
    with warnings.catch_warnings(record=True) as caught:
        warnings.simplefilter("always")
        for name in ("sat.tif", "nan.tif", "flat.tif", "empty.tif"):
            io.load_volume(tmp_path / name)
    said = {
        (w.message.code, str(w.message).split(": ", 1)[1])
        for w in caught
        if isinstance(w.message, DataNote)
    }
    codes = {c for c, _ in said}
    assert {"saturated", "nan", "negative", "no_contrast"} <= codes
    assert any("2.08% of the pixels are at 255" in t for c, t in said if c == "saturated")
    assert any("values go down to -3.5" in t for c, t in said if c == "negative")
    assert any("every voxel holds 9" in t for c, t in said if c == "no_contrast")


def test_a_green_only_picture_is_said_once_for_the_file_not_once_per_empty_channel(tmp_path):
    # red and blue are all 0, green varies: one note of the channel that holds signal, with it as a field
    rgb = np.zeros((8, 8, 3), np.uint8)
    rgb[..., 1] = np.arange(64, dtype=np.uint8).reshape(8, 8)
    Image.fromarray(rgb).save(tmp_path / "green.png")
    with warnings.catch_warnings(record=True) as caught:
        warnings.simplefilter("always")
        io.load_image(tmp_path / "green.png")
    said = [
        w.message
        for w in caught
        if isinstance(w.message, DataNote) and w.message.code != "uncalibrated"
    ]
    assert [(m.code, m.fields) for m in said] == [
        ("signal_channels", {"signal": [1], "empty": [0, 2]})
    ]
    assert str(said[0]).endswith(
        "green.png: only the green channel holds signal; the other channels hold one value at "
        "every pixel, so this says nothing of a measure of them."
    )
    # unnamed channels are said by number, and several that vary by their names together
    arr = np.zeros((4, 8, 8), np.uint8)
    arr[0] = arr[3] = np.arange(64, dtype=np.uint8).reshape(8, 8)
    with warnings.catch_warnings(record=True) as caught:
        warnings.simplefilter("always")
        qc.check_values(arr, tmp_path / "four.tif", ["Ch1", "Ch2", "Ch3", "Ch4"])
        qc.check_values(arr, tmp_path / "named.tif", ["Red", "Green", "Blue", "Alpha"])
    assert [str(w.message).split(": ", 1)[1].split(";")[0] for w in caught] == [
        "only channels 1 and 4 hold signal",
        "only the red and alpha channels hold signal",
    ]


def test_an_empty_channel_beside_channels_that_vary_is_no_file_without_contrast(tmp_path):
    # an RGB picture whose blue is all 0: its green is measured as usual (r14 ood N3)
    rgb = np.dstack(
        [np.arange(64, dtype=np.uint8).reshape(8, 8)] * 2 + [np.zeros((8, 8), np.uint8)]
    )
    Image.fromarray(rgb).save(tmp_path / "pic.png")
    with warnings.catch_warnings(record=True) as caught:
        warnings.simplefilter("always")
        io.load_image(tmp_path / "pic.png")
    said = [
        (w.message.code, str(w.message).split("/", 1)[1])
        for w in caught
        if isinstance(w.message, DataNote) and w.message.code != "uncalibrated"
    ]
    assert said == [
        (
            "empty_channel",
            "pic.png: channel 3 holds 0 at every pixel; the file's other channels vary, "
            "so this says nothing of a measure of them.",
        )
    ]
    # the channel as a field, counted from 0 as a run's record counts channels
    assert [
        w.message.fields for w in caught if getattr(w.message, "code", "") == "empty_channel"
    ] == [{"channel": 2}]
    # every channel flat: the file has no contrast, said of each channel, in pixels for an image
    Image.fromarray(np.zeros((8, 8, 3), np.uint8)).save(tmp_path / "flat.png")
    with warnings.catch_warnings(record=True) as caught:
        warnings.simplefilter("always")
        io.load_image(tmp_path / "flat.png")
    flat = [str(w.message).split("/", 1)[1] for w in caught if isinstance(w.message, DataNote)]
    assert [t for t in flat if "no contrast" in t] == [
        f"flat.png: channel {c}: every pixel holds 0: there is no contrast to measure."
        for c in (1, 2, 3)
    ]


def test_rgb_pictures_name_their_channels_by_colour(tmp_path):
    rgb = np.dstack([np.full((8, 8), v, np.uint8) for v in (10, 20, 30)])
    Image.fromarray(rgb).save(tmp_path / "pic.png")
    tifffile.imwrite(tmp_path / "pic.tif", rgb, photometric="rgb")
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        for name in ("pic.png", "pic.tif"):
            arr, meta = io.load_image(tmp_path / name)
            assert arr.shape == (3, 8, 8) and meta["channel_names"] == ["Red", "Green", "Blue"]


def _timelapse(path: Path):
    """An ImageJ TZYX time-lapse of 3 time points, time point t holding t + 1."""
    data = np.stack([np.full((2, 8, 8), t + 1, np.uint16) for t in range(3)])
    data[:, :, 0, 0] = 0  # some contrast
    tifffile.imwrite(path, data, imagej=True, metadata={"axes": "TZYX"})


def test_a_time_lapse_is_read_as_asked_and_said(tmp_path):
    _timelapse(tmp_path / "t.tif")
    with pytest.warns(DataNote, match="time-lapse of 3 time points: only the first"):
        arr, meta = io.load_volume(tmp_path / "t.tif")
    assert arr[0, 0, 1, 1] == 1 and meta["time_points"] == 3
    with io.reading(time_points="max"), pytest.warns(DataNote, match="maximum over time"):
        arr, _ = io.load_volume(tmp_path / "t.tif")
    assert arr[0, 0, 1, 1] == 3
    from fluorostats.io_canonical import time_points

    with time_points("max"), pytest.warns(DataNote, match="maximum over time"):
        assert io.load_volume(tmp_path / "t.tif")[0][0, 0, 1, 1] == 3


def test_the_uncalibrated_note_speaks_of_the_image_it_is_about(tmp_path):
    """A single plane has no volumes; the note asks for the microscope's pixel size in words,
    not a setting's key."""
    tifffile.imwrite(tmp_path / "plane.tif", _blobs((16, 16), dtype=np.uint8))
    with pytest.warns(DataNote) as got:
        io.load_image(tmp_path / "plane.tif")
    said = " ".join(str(w.message) for w in got if "calibration" in str(w.message))
    assert "lengths, areas and densities" in said and "volumes" not in said
    assert said.endswith("Check the pixel size the microscope saved with the file.")
    # in pixels, not a "1.0 µm per pixel on that axis" beside "pixel units" (r33 app-real N4)
    assert (
        "along y/x are in pixels, not µm" in said and "1.0" not in said and "that axis" not in said
    )
    tifffile.imwrite(tmp_path / "stack.tif", _blobs((3, 16, 16)))
    with pytest.warns(DataNote, match="lengths, areas, volumes and densities") as vol:
        io.load_volume(tmp_path / "stack.tif")
    assert "along y/x are in pixels, not µm" in str(vol[0].message)


def test_a_pixel_size_given_is_used_only_where_the_file_has_none(tmp_path, monkeypatch):
    tifffile.imwrite(tmp_path / "bare.tif", _blobs((3, 16, 16)))
    monkeypatch.setenv(io.Z_STEP_ENV, "9")  # restored as it was when the block ends
    with io.reading(pixel_size_um=0.25, z_step_um=2):
        with pytest.warns(
            DataNote, match=r"using the size given for the run \(z 2 µm, y 0.25 µm"
        ) as given:
            _, meta = io.load_volume(tmp_path / "bare.tif")
    sizes = [w.message.fields for w in given if w.message.code == "pixel_size_given"]
    assert sizes == [{"size_um": {"z": 2.0, "y": 0.25, "x": 0.25}}]
    assert meta["voxel_size_um"] == (2.0, 0.25, 0.25)
    assert meta["voxel_size_source"] == "z:user,y:user,x:user"
    assert io.given_voxel_size() == {"z": 9.0, "y": None, "x": None}
    with io.reading(pixel_size_um=0.25), pytest.warns(DataNote) as rec:
        _, meta = io.load_volume(tmp_path / "bare.tif")
    # z given by the environment (9), y and x by the block; nothing left uncalibrated
    assert meta["voxel_size_um"] == (9.0, 0.25, 0.25)
    assert not any(w.message.code == "uncalibrated" for w in rec)


def test_the_uncalibrated_note_says_the_in_plane_size_it_was_given_not_read(tmp_path):
    # r35 real-data N1: a stack with no sizes at all, run with a pixel size, lacks only its z-step;
    # its in-plane size was given, and the note's fields said neither read nor given
    tifffile.imwrite(tmp_path / "bare.tif", _blobs((6, 16, 16)), metadata={"axes": "ZYX"})
    with io.reading(pixel_size_um=0.25), pytest.warns(DataNote) as rec:
        io.load_volume(tmp_path / "bare.tif")
    said = [w.message.fields for w in rec if w.message.code == "uncalibrated"]
    assert said == [{"axes": ["z"], "read_um": {}, "given_um": {"y": 0.25, "x": 0.25}}]


def test_given_size_fills_only_uncalibrated_axes():
    flat = {"voxel_size_um": (1.0, 1.0, 1.0), "voxel_size_source": "y:default,x:default"}
    meta, note = io.given_size(flat, 0.5, None)
    assert meta["voxel_size_um"] == (1.0, 0.5, 0.5) and "y 0.5 µm" in note
    calibrated = {"voxel_size_um": (2.0, 1.0, 1.0), "voxel_size_source": "z:file,y:file,x:file"}
    assert io.given_size(calibrated, 0.5, 3.0) == (calibrated, None)


# --- the files a folder analysis measures -----------------------------------------


def test_one_picture_in_two_formats_is_measured_once_from_its_lossless_copy(tmp_path):
    root = tmp_path / "in"
    (root / "A").mkdir(parents=True)
    img = Image.fromarray(_blobs((32, 32), dtype=np.uint8))
    img.save(root / "A" / "a1.png")
    img.save(root / "A" / "a1.jpg")
    img.save(root / "A" / "a2.jpg")  # a JPEG alone: measured, and said to be lossy
    with pytest.warns(DataNote, match="a JPEG, compressed lossily"):
        io.load_image(root / "A" / "a2.jpg")
    found, _, _ = cli_paths.find_samples(root, volumes=False, echo=False)
    assert [f.name for f in found] == ["a1.png", "a2.jpg"]
    assert cli_paths.same_picture([root / "A" / "x.ome.tif", root / "A" / "x.npy"]) == {
        root / "A" / "x.npy": root / "A" / "x.ome.tif"
    }
    out = tmp_path / "out"
    r = CliRunner().invoke(
        cli, ["quant2d", "--input", str(root), "--output", str(out), "--no-plots", "--no-overlays"]
    )
    assert r.exit_code == 0, r.output
    assert "A/a1.jpg (a1.png measured)" in r.output
    noted = json.loads((out / "run_config.json").read_text())["notes"]
    assert {"code": "lossy", "text": next(n["text"] for n in noted if n["code"] == "lossy")}
    assert any(n["code"] == "lossy" and n["text"].startswith("A/a2.jpg: a JPEG") for n in noted)


def test_the_command_line_prints_warnings_as_plain_lines(tmp_path):
    """A run's log says each note as one plain line, not Python's "file.py:123: DataNote:"."""
    import os
    import subprocess
    import sys

    (tmp_path / "in" / "A").mkdir(parents=True)
    Image.fromarray(_blobs((32, 32), dtype=np.uint8)).save(tmp_path / "in" / "A" / "a.jpg")
    args = ["--input", str(tmp_path / "in"), "--no-plots", "--no-overlays", "--workers", "1"]
    env = {**os.environ, "PYTHONPATH": str(Path(notes.__file__).parents[1]), "MPLBACKEND": "Agg"}
    for out in ("o1", "o2"):  # in a process of its own (the log a user sees), and in this one
        cmd = ["quant2d", *args, "--output", str(tmp_path / out)]
        if out == "o1":
            run = [sys.executable, "-m", "fluorostats", *cmd]
            r = subprocess.run(run, env=env, capture_output=True, text=True)
            assert r.returncode == 0, r.stderr[-2000:]
            assert "note: A/a.jpg: a JPEG, compressed lossily" in r.stderr
            assert ".py:" not in r.stderr and "DataNote" not in r.stderr
        else:
            assert CliRunner().invoke(cli, cmd).exit_code == 0
            assert warnings.formatwarning is not notes.plain  # put back when it ends
    assert notes.plain("odd", UserWarning, "x.py", 1) == "warning: odd\n"


# --- measuring ----------------------------------------------------------------------

SEG = {"sigma": 1.0, "bg_radius": 0, "threshold": "otsu", "threshold_scale": 1.0, "min_size": 0}


def test_segmentation_refuses_no_contrast_and_leaves_nan_out():
    with pytest.raises(ValueError, match="no contrast: every voxel holds 5"):
        cli_measure.segment_with_options(np.full((4, 8, 8), 5, np.uint16), **SEG)
    with pytest.raises(ValueError, match="no voxel holds a number"):
        cli_measure.segment_with_options(np.full((4, 8, 8), np.nan), **SEG)
    img = _blobs((6, 24, 24)).astype(np.float64)
    img[:, :3] = np.nan
    with pytest.warns(DataNote, match="left out of the area and volume fractions"):
        _, mask = cli_measure.segment_with_options(img, **SEG)
    assert mask.any() and not mask[:, :3].any()


def test_several_green_dye_names_say_which_was_measured():
    names = ["Hoechst", "Phalloidin-Alexa 488", "MitoTracker Red", "LysoTracker Green"]
    with pytest.warns(
        DataNote, match=r"channels 2 and 4 \(Phalloidin-Alexa 488, LysoTracker"
    ) as rec:
        assert preprocess.green_channel_index(names, 4) == 1
    assert rec[0].message.code == "channel_first_of_several"
    assert "measured channel 2, the first" in str(rec[0].message)
    with warnings.catch_warnings():  # one green dye: nothing to say
        warnings.simplefilter("error", DataNote)
        assert preprocess.green_channel_index(names[:3], 3) == 1


def test_a_channel_taken_by_position_is_a_note():
    with pytest.warns(DataNote, match=r"measured channel 2 \(Cy5\), taken by position") as rec:
        assert preprocess.green_channel_index(["tdTomato", "Cy5", "SiR"], 3) == 1
    assert rec[0].message.code == "channel_position"
    with pytest.warns(DataNote, match="channels \\(no names\\)"):
        preprocess.green_channel_index([], 5)


def test_quant3d_records_what_it_read(tmp_path):
    root = tmp_path / "in"
    for cond in ("A", "B"):
        (root / cond).mkdir(parents=True)
        for i in range(2):
            data = np.stack([_blobs((4, 24, 24), seed=i + t) for t in range(3)])
            tifffile.imwrite(
                root / cond / f"s{i}.tif", data, imagej=True, metadata={"axes": "TZYX"}
            )
    out = tmp_path / "out"
    args = ["quant3d", "--input", str(root), "--output", str(out), "--no-plots", "--no-overlays"]
    r = CliRunner().invoke(cli, [*args, "--time-points", "max", "--workers", "1"])
    assert r.exit_code == 0, r.output
    noted = json.loads((out / "run_config.json").read_text())["notes"]
    assert {
        "code": "time_points",
        "text": "A/s0.tif: a time-lapse of 3 time points: taking the maximum over time.",
    } in noted
    # the option is the run's own: a later read takes the first time point again
    with pytest.warns(DataNote, match="only the first"):
        io.load_volume(root / "A" / "s0.tif")


# --- depth --------------------------------------------------------------------------


def test_depth_leaves_nan_out_of_each_slice():
    vol = np.ones((3, 4, 4))
    vol[0, 0, :] = np.nan
    vol[1, 0, 0] = 5.0
    vol[2] = np.nan
    prof = depth.intensity_depth_profile(vol, 1.0)
    assert prof.mean[0] == 1.0 and prof.mean[1] == pytest.approx(20 / 16)
    assert np.isnan(prof.mean[2])
    median = depth.intensity_depth_profile(vol, 1.0, reducer="median")
    assert median.mean[1] == 1.0


def test_a_short_stack_keeps_a_depth_beyond_its_reference_and_is_not_fitted():
    prof = depth.intensity_depth_profile(np.stack([np.full((4, 4), v) for v in (4.0, 2.0)]), 2.0)
    norm = depth.normalize_to_surface(prof, n_surface=3)
    assert norm.surface_reference == 4.0 and list(norm.normalized) == [1.0, 0.5]
    fit = depth.fit_penetration_depth(np.array([0.0, 2, 4]), np.array([9.0, 5, 3]))
    assert not fit.fit_ok and fit.censored == depth.TOO_FEW_SLICES and np.isnan(fit.lambda_um)


def test_depth_takes_values_below_zero_as_zero_and_says_so(capsys):
    vol = _blobs((5, 16, 16)).astype(np.int16) - 30
    meta = {"voxel_size_um": (2.0, 1.0, 1.0), "voxel_size_source": "z:file", "channel_names": ["a"]}
    cfg = {
        "channel": 0,
        "reducer": "mean",
        "n_surface": 3,
        "windows": [("full",)],
        "fit_offset": False,
        "fit_r2_threshold": 0.85,
    }
    with pytest.warns(DataNote, match="below zero .* set to 0"):
        r = depth_batch.analyse_volume(vol[None], meta, None, cfg, "s.tif")
    assert r["surface_reference"] > 0 and (r["raw_mean"] >= 0).all()
    assert depth_batch._non_negative(np.ones((2, 2), np.int16), "x") is not None
    short = depth.PenetrationFit(
        np.nan, np.nan, None, np.nan, np.nan, 3, False, depth.TOO_FEW_SLICES
    )
    print_lambda_summary(
        [{"group": "A", "role": "primary", "stack": "s", "result": {"fit": short}}], False, []
    )
    assert "too few slices for λ: 3, at least 4 needed" in capsys.readouterr().out


def test_domains_refuses_nan_with_a_reason():
    vol = _blobs((4, 16, 16)).astype(np.float64)
    vol[0, 0, 0] = np.nan
    meta = {"voxel_size_um": (1.0, 1.0, 1.0)}
    cfg = {"channel": 0, "downsample_xy": 1}
    with pytest.raises(ValueError, match=r"s.tif: 0.1% of its voxels are not a number"):
        domains_batch.analyse_volume(vol[None], meta, 0.0, cfg, "s.tif")


@contextlib.contextmanager
def _no_global_filters():
    """While the block runs, any use of the process-wide `warnings.catch_warnings`
    fails: it is not thread-safe, and requests run in threads."""
    kept = warnings.catch_warnings

    def refused(*a, **k):
        raise AssertionError("warnings.catch_warnings changes every thread's filters")

    warnings.catch_warnings = refused  # type: ignore[assignment,misc]
    try:
        yield
    finally:
        warnings.catch_warnings = kept  # type: ignore[misc]


def test_notes_of_concurrent_calls_stay_with_their_call_and_leave_the_filters_alone():
    """Requests run in threads: each call's notes reach only its own sink, and silencing
    NaN warnings in one never changes the process's warning filters for another."""
    from concurrent.futures import ThreadPoolExecutor

    from fluorostats.gui.stacks import Stack, imaging

    filters = list(warnings.filters)
    nan = np.full((1, 2, 4, 4), np.nan, np.float32)
    stack = Stack(Path("n.tif"), nan, {"voxel_size_um": (1.0, 1.0, 1.0)}, [(0.0, 1.0)], [])

    def call(i: int) -> list[str]:
        with notes.collecting() as caught:
            for _ in range(50):
                notes.note(f"file {i}: a note", "nan")
                assert imaging(stack)["constant"] is None
                assert depth.intensity_depth_profile(nan[0], 1.0).mean.size == 2
        return sorted({str(w.message) for w in caught})

    with _no_global_filters(), ThreadPoolExecutor(8) as pool:
        got = list(pool.map(call, range(16)))
    assert got == [[f"file {i}: a note"] for i in range(16)]
    assert list(warnings.filters) == filters


def test_counting_time_points_leaves_the_warning_filters_alone(tmp_path):
    tifffile.imwrite(tmp_path / "s.tif", np.zeros((3, 4, 4), np.uint16))
    filters = list(warnings.filters)
    with _no_global_filters():
        assert io.time_point_count(tmp_path / "s.tif") == 1
    assert list(warnings.filters) == filters


def test_a_note_is_printed_once_per_file_however_often_the_analysis_raises_it(tmp_path):
    """r35 real-data R35-1 / r35 app-real F5: the label hint was raised by each count method
    and each caller, from places of their own, so the console and the job log printed it 4 to
    6 times a file."""
    live = np.zeros((96, 96), np.uint16)
    yy, xx = np.mgrid[:96, :96]
    for i, (cy, cx) in enumerate([(16, 16), (16, 48), (16, 80), (48, 16), (48, 48), (48, 80)], 1):
        live[(yy - cy) ** 2 + (xx - cx) ** 2 < 81] = i
    stacks = []
    for i in range(8):
        path = tmp_path / f"s{i}.npy"
        np.save(path, np.stack([live, np.where(live > 0, 400, 20).astype(np.uint16)])[:, None])
        stacks.append({"label": f"s{i}", "path": str(path)})
    manifest = {
        "live_channel": 0,
        "dead_channel": 1,
        "seg": {"method": "otsu", "min_size": 5},
        "count_method": "all",
        "output_dir": str(tmp_path / "out"),
        "groups": [{"name": "ctrl", "stacks": stacks}],
    }
    (tmp_path / "m.json").write_text(json.dumps(manifest))
    import os
    import subprocess
    import sys

    env = {**os.environ, "PYTHONPATH": str(Path(notes.__file__).parents[1]), "MPLBACKEND": "Agg"}
    cmd = [sys.executable, "-m", "fluorostats", "viability", str(tmp_path / "m.json")]
    r = subprocess.run([*cmd, "--workers", "1"], env=env, capture_output=True, text=True)
    assert r.returncode == 0, r.stderr[-2000:]
    lines = r.stderr.splitlines()
    assert len([ln for ln in lines if "looks like a label image" in ln]) == 8
    said = [ln for ln in lines if ln.startswith("note: ")]
    assert len(set(said)) == len(said)  # no note, of any kind, is said twice for a file
