"""quant2d / quant3d --conditions: an experiment's conditions (a manifest's groups) in
place of --condition-from, so a flat folder can be compared by condition and a stack
the experiment left out is never measured."""

import json

import numpy as np
import pandas as pd
import pytest
import tifffile
from click.testing import CliRunner

from cli_data import blob_2d, make_dataset
from fluorostats import plots
from fluorostats.cli import cli


def _conditions(path, groups):
    path.write_text(json.dumps({"groups": groups}), encoding="utf-8")
    return path


def test_conditions_measure_a_label_image_they_name(tmp_path):
    # the experiment kept a mask beside its image as a sample: the groups decide, never the name
    make_dataset(tmp_path / "in", blob_2d)
    root = tmp_path / "in"
    tifffile.imwrite(root / "Glass" / "s0_mask.tif", (blob_2d(0) > 0).astype(np.uint8))
    paths = ["in/Glass/s0.tif", "in/Glass/s0_mask.tif", "in/Hollow/s0.tif", "in/Hollow/s1.tif"]
    groups = [
        {"name": "A", "stacks": [{"path": p} for p in paths[:2]]},
        {"name": "B", "stacks": [{"path": p} for p in paths[2:]]},
    ]
    cond = _conditions(tmp_path / "conditions.json", groups)
    args = ["quant2d", "--input", str(root), "--no-overlays", "--no-plots", "--workers", "1"]
    out = ["--conditions", str(cond), "--output", str(tmp_path / "o")]
    res = CliRunner().invoke(cli, [*args, *out])
    assert res.exit_code == 0, res.output
    assert "s0_mask.tif" in set(pd.read_csv(tmp_path / "o" / "per_file.csv")["file"])
    config = json.loads((tmp_path / "o" / "run_config.json").read_text())
    assert config["label_images"] == "none" and "label_images_left_out" not in config


def test_conditions_file_groups_the_files_it_names_in_its_order_and_colours(tmp_path, monkeypatch):
    make_dataset(tmp_path / "in", blob_2d)
    calls = []
    real = plots.boxplot_by_condition
    monkeypatch.setattr(
        plots, "boxplot_by_condition", lambda *a, **k: calls.append(k) or real(*a, **k)
    )
    root = tmp_path / "in"
    groups = [
        {"name": "Late", "color": "#123456", "stacks": [{"path": "in/Hollow/s0.tif"}, {"path": str(root / "Glass" / "s2.tif")}]},
        {"name": "Early", "control": True, "color": "#654321", "stacks": [{"path": "in/Glass/s0.tif"}, {"path": "in/Glass/s1.tif"}]},
    ]  # fmt: skip
    cond = _conditions(tmp_path / "conditions.json", groups)
    args = ["quant2d", "--input", str(root), "--no-overlays", "--workers", "1"]
    out = ["--conditions", str(cond), "--output", str(tmp_path / "o")]
    res = CliRunner().invoke(cli, [*args, *out])
    assert res.exit_code == 0, res.output
    # by their folders: files of one name in two folders are two names, never one said twice
    said = (
        "2 files in the folder are in no condition, so not measured: Hollow/s1.tif, Hollow/s2.tif"
    )
    assert said in res.output
    per_file = pd.read_csv(tmp_path / "o" / "per_file.csv")
    assert list(zip(per_file["condition"], per_file["file"], per_file["replicate"])) == [
        ("Late", "s0.tif", 1),
        ("Late", "s2.tif", 2),
        ("Early", "s0.tif", 1),
        ("Early", "s1.tif", 2),
    ]
    # two "s0.tif" from different folders: the last column tells them apart
    assert per_file.columns[-1] == "path"
    assert list(per_file["path"]) == [
        "Hollow/s0.tif",
        "Glass/s2.tif",
        "Glass/s0.tif",
        "Glass/s1.tif",
    ]
    assert calls[0]["order"] == ["Late", "Early"]
    assert calls[0]["palette"] == {"Late": "#123456", "Early": "#654321"}
    config = json.loads((tmp_path / "o" / "run_config.json").read_text())
    assert config["conditions"] == str(cond)
    resolved = config["resolved"]["groups"]
    assert [(g["name"], g.get("control"), len(g["stacks"])) for g in resolved] == [
        ("Late", None, 2),
        ("Early", True, 2),
    ]
    assert resolved[1]["stacks"][0]["path"] == str((root / "Glass" / "s0.tif").resolve())
    # --plot-order and --plot-colors still win over the groups'
    calls.clear()
    look = ["--plot-order", "Early", "--plot-colors", "Late=#000000"]
    out = ["--conditions", str(cond), "--output", str(tmp_path / "p")]
    res = CliRunner().invoke(cli, [*args, *look, *out])
    assert res.exit_code == 0, res.output
    assert calls[0]["order"] == ["Early", "Late"]
    assert calls[0]["palette"] == {"Late": "#000000", "Early": "#654321"}


def test_conditions_record_extra_fields_without_measuring_them(tmp_path):
    # an experiment's extra fields (role aux) go with their condition: recorded, never measured
    make_dataset(tmp_path / "in", blob_2d)
    root = tmp_path / "in"
    groups = [
        {"name": "A", "stacks": [{"path": "in/Glass/s0.tif"}, {"path": "in/Glass/s1.tif", "role": "aux"}]},
        {"name": "B", "stacks": [{"path": "in/Hollow/s0.tif"}, {"path": "in/Hollow/s1.tif"}]},
    ]  # fmt: skip
    cond = _conditions(tmp_path / "conditions.json", groups)
    args = ["quant2d", "--input", str(root), "--no-overlays", "--no-plots", "--workers", "1"]
    res = CliRunner().invoke(
        cli, [*args, "--conditions", str(cond), "--output", str(tmp_path / "o")]
    )
    assert res.exit_code == 0, res.output
    assert "Extra fields, recorded and not measured: Glass/s1.tif" in res.output
    per_file = pd.read_csv(tmp_path / "o" / "per_file.csv")
    assert list(zip(per_file["condition"], per_file["path"])) == [
        ("A", "Glass/s0.tif"),
        ("B", "Hollow/s0.tif"),
        ("B", "Hollow/s1.tif"),
    ]
    resolved = json.loads((tmp_path / "o" / "run_config.json").read_text())["resolved"]["groups"]
    assert resolved[0]["stacks"] == [
        {"path": str((root / "Glass" / "s0.tif").resolve())},
        {"path": str((root / "Glass" / "s1.tif").resolve()), "role": "aux"},
    ]


@pytest.mark.parametrize(
    "content, said",
    [
        ("not json", "not a JSON object with a list of groups"),
        ('{"groups": 3}', "every group needs a name and a list of stacks"),
        ('{"groups": [{"name": " ", "stacks": []}]}', "every group needs a name"),
        ('{"groups": [{"name": "A", "stacks": [{}]}]}', "a stack of A has no path"),
        ('{"groups": [{"name": "日 1", "stacks": []}, {"name": "日 1", "stacks": []}]}', "two groups are named 日 1"),
        ('{"groups": [{"name": "A", "stacks": [{"path": "in/nope.tif"}]}]}', "in/nope.tif is not one of the files found"),
        (
            '{"groups": [{"name": "A", "stacks": [{"path": "in/Glass/s0.tif"}]}, {"name": "B", "stacks": [{"path": "in/Glass/s0.tif"}]}]}',
            "in/Glass/s0.tif is in both A and B",
        ),
        (
            '{"groups": [{"name": "A", "stacks": [{"path": "in/Glass/s0.tif"}, {"path": "in/Glass/s0.tif", "role": "aux"}]}]}',
            "in/Glass/s0.tif is in both A and A",
        ),
        ('{"groups": [{"name": "A", "stacks": [{"path": "in/Glass/s0.tif", "role": "blank"}]}]}', "a stack of A has an unknown role blank"),
    ],
)  # fmt: skip
def test_conditions_file_refuses_what_it_cannot_read(tmp_path, content, said):
    make_dataset(tmp_path / "in", blob_2d)
    cond = tmp_path / "conditions.json"
    cond.write_text(content, encoding="utf-8")
    args = ["quant3d", "--input", str(tmp_path / "in"), "--output", str(tmp_path / "o")]
    res = CliRunner().invoke(cli, [*args, "--conditions", str(cond)])
    assert res.exit_code == 2 and said in " ".join(res.output.split())


def test_a_bad_colour_in_conditions_is_refused_before_any_file_is_measured(tmp_path):
    # cycle orch #2: every file was measured, then the plots died in matplotlib, leaving
    # an "incomplete" record
    make_dataset(tmp_path / "in", blob_2d)
    groups = [{"name": "A", "color": "blurple", "stacks": [{"path": "in/Glass/s0.tif"}]}]
    cond = _conditions(tmp_path / "c.json", groups)
    out = tmp_path / "o"
    args = ["quant2d", "--input", str(tmp_path / "in"), "--output", str(out)]
    res = CliRunner().invoke(cli, [*args, "--conditions", str(cond)])
    assert res.exit_code == 2 and "color 'blurple' is not a matplotlib colour" in res.output
    assert not out.exists()


def test_conditions_and_condition_from_are_not_given_together(tmp_path):
    make_dataset(tmp_path / "in", blob_2d)
    groups = [{"name": "A", "stacks": [{"path": "in/Glass/s0.tif"}]}]
    cond = _conditions(tmp_path / "c.json", groups)
    args = ["quant2d", "--input", str(tmp_path / "in"), "--output", str(tmp_path / "o")]
    res = CliRunner().invoke(cli, [*args, "--conditions", str(cond), "--condition-from", "parent"])
    assert res.exit_code == 2 and "--condition-from and --conditions both name" in res.output


def _timelapse(path, seed):
    """A TZYX time-lapse of 3 time points whose bright cube grows with time."""
    frames = []
    for t in range(3):
        vol = np.random.default_rng(seed + t).integers(0, 40, (6, 32, 32)).astype(np.uint16)
        vol[1:5, 4 : 10 + 6 * t, 4:20] = 900
        frames.append(vol)
    tifffile.imwrite(path, np.stack(frames), imagej=True, metadata={"axes": "TZYX"})


@pytest.mark.parametrize("each", [[], ["--time-points", "each"]])
def test_conditions_take_a_time_point_per_stack_so_time_can_be_the_condition(tmp_path, each):
    """A stack named at a time point is that time point alone, even with --time-points each."""
    root = tmp_path / "in"
    root.mkdir()
    for i in range(2):
        _timelapse(root / f"s{i}.tif", 10 * i)
    groups = [
        {"name": f"t {t + 1}", "stacks": [{"path": f"in/s{i}.tif", "time_point": t} for i in range(2)]}
        for t in (0, 2)
    ]  # fmt: skip
    cond = _conditions(tmp_path / "conditions.json", groups)
    args = ["quant3d", "--input", str(root), "--no-overlays", "--no-plots", "--no-skeleton"]
    out = ["--conditions", str(cond), "--output", str(tmp_path / "o"), "--workers", "1", *each]
    res = CliRunner().invoke(cli, [*args, *out])
    assert res.exit_code == 0, res.output
    df = pd.read_csv(tmp_path / "o" / "per_file.csv")
    assert sorted(df["condition"]) == ["t 1", "t 1", "t 3", "t 3"]
    by = df.groupby("condition")["volume_fraction"].mean()
    assert by["t 3"] > 2 * by["t 1"]  # each stack measured at the time point it names
    recorded = json.loads((tmp_path / "o" / "run_config.json").read_text())["resolved"]["groups"]
    assert [st["time_point"] for g in recorded for st in g["stacks"]] == [0, 0, 2, 2]


@pytest.mark.parametrize(
    "time_point, said",
    [
        (3, "s0.tif has 3 time points; time_point 3 is not one (counted from 0)"),
        (-1, "time_point -1 of in/s0.tif is not a time point counted from 0"),
        (True, "time_point True of in/s0.tif is not a time point counted from 0"),
    ],
)
def test_conditions_refuse_a_time_point_the_file_does_not_have(tmp_path, time_point, said):
    (tmp_path / "in").mkdir()
    _timelapse(tmp_path / "in" / "s0.tif", 0)
    stacks = [{"path": "in/s0.tif", "time_point": time_point}]
    cond = _conditions(tmp_path / "c.json", [{"name": "A", "stacks": stacks}])
    args = ["quant3d", "--input", str(tmp_path / "in"), "--output", str(tmp_path / "o")]
    res = CliRunner().invoke(cli, [*args, "--conditions", str(cond)])
    assert res.exit_code == 2 and said in " ".join(res.output.split())


def test_conditions_refuse_one_time_point_named_twice(tmp_path):
    (tmp_path / "in").mkdir()
    _timelapse(tmp_path / "in" / "s0.tif", 0)
    groups = [{"name": n, "stacks": [{"path": "in/s0.tif", "time_point": 1}]} for n in "AB"]
    cond = _conditions(tmp_path / "c.json", groups)
    args = ["quant3d", "--input", str(tmp_path / "in"), "--output", str(tmp_path / "o")]
    res = CliRunner().invoke(cli, [*args, "--conditions", str(cond)])
    assert res.exit_code == 2 and "in/s0.tif (time point 1) is in both A and B" in res.output


def _run_named(tmp_path, groups):
    make_dataset(tmp_path / "in", blob_2d)
    cond = _conditions(tmp_path / "conditions.json", groups)
    args = [
        "quant2d",
        "--input",
        str(tmp_path / "in"),
        "--no-overlays",
        "--no-plots",
        "--workers",
        "1",
    ]
    return CliRunner().invoke(
        cli, [*args, "--conditions", str(cond), "--output", str(tmp_path / "o")]
    )


def test_conditions_record_that_a_group_was_named_by_the_file_names(tmp_path):
    # the experiment's "Split by file name" says how its conditions were named, as --condition-from filename does
    groups = [
        {"name": "A", "named_by": "filename", "stacks": [{"path": "in/Glass/s0.tif"}]},
        {"name": "B", "stacks": [{"path": "in/Hollow/s0.tif"}]},
    ]  # fmt: skip
    res = _run_named(tmp_path, groups)
    assert res.exit_code == 0, res.output
    resolved = json.loads((tmp_path / "o" / "run_config.json").read_text())["resolved"]["groups"]
    assert [g.get("named_by") for g in resolved] == ["filename", None]


def test_conditions_refuse_a_way_of_naming_they_do_not_know(tmp_path):
    res = _run_named(
        tmp_path, [{"name": "A", "named_by": "colour", "stacks": [{"path": "in/Glass/s0.tif"}]}]
    )
    assert res.exit_code == 2
    assert "named_by colour of A is not one it knows (filename)" in res.output
