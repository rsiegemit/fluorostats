"""Files an experiment would count twice (fluorostats.gui.duplicates)."""

from __future__ import annotations

import json
import os

import pandas as pd
import pytest
import tifffile
from click.testing import CliRunner

from cli_data import blob_2d
from fluorostats.cli import cli

pytest.importorskip("fastapi")

from gui_data import served  # noqa: E402


@pytest.fixture
def env(tmp_path):
    return served(tmp_path)


def test_links_and_byte_identical_copies_are_found_and_nothing_else(env):
    c, root = env["client"], env["root"]
    real = root / "Day 14"
    real.mkdir()
    (real / "top3.oib").write_bytes(b"stack-a" * 100)
    (real / "top5.oib").write_bytes(b"stack-a" * 100)  # a copy
    (real / "top6.oib").write_bytes(b"stack-b" * 100)  # same size, other bytes
    (real / "other.oib").write_bytes(b"x")
    linked = root / "_linked"
    os.symlink(real, linked)
    paths = [
        str(real / "top3.oib"), str(real / "top5.oib"), str(real / "top6.oib"),
        str(real / "other.oib"), str(linked / "top6.oib"), str(root / "Day 14"),
    ]  # fmt: skip
    found = c.post("/api/files/duplicates", json={"paths": paths}).json()
    link = {"paths": [str(real / "top6.oib"), str(linked / "top6.oib")], "how": "link"}
    assert {**link, "real": str(real / "top6.oib")} in found  # the file itself, not the link
    copy = {"paths": [str(real / "top3.oib"), str(real / "top5.oib")], "how": "copy"}
    assert {**copy, "real": None} in found
    assert len(found) == 2
    assert c.post("/api/files/duplicates", json={"paths": paths}).json() == found  # digests kept
    assert c.post("/api/files/duplicates", json={"paths": ["/etc/hosts"]}).status_code == 403


def test_stacks_of_one_size_are_read_whole_only_when_their_beginnings_match(env, monkeypatch):
    """(cycle server #5) Stacks of one acquisition share a size: each was read whole to
    tell them apart, gigabytes before Experiment showed its notice."""
    from fluorostats.gui import duplicates

    c, root = env["client"], env["root"]
    whole: list[str] = []
    digest = duplicates._digest

    def spied(p, limit=None):
        if limit is None:
            whole.append(p.name)
        return digest(p, limit)

    monkeypatch.setattr(duplicates, "_digest", spied)
    size = 3 * duplicates.HEAD_BYTES
    (root / "a.tif").write_bytes(b"a" + bytes(size - 1))
    (root / "b.tif").write_bytes(b"b" + bytes(size - 1))
    (root / "c.tif").write_bytes(bytes(size - 1) + b"c")  # its beginning is d's
    (root / "d.tif").write_bytes(bytes(size - 1) + b"d")
    (root / "e.tif").write_bytes(bytes(size - 1) + b"c")  # c's copy
    paths = [str(root / f"{n}.tif") for n in "abcde"]
    found = c.post("/api/files/duplicates", json={"paths": paths}).json()
    assert found == [{"paths": [paths[2], paths[4]], "how": "copy", "real": None}]
    assert sorted(whole) == ["c.tif", "d.tif", "e.tif"]


def test_links_with_no_one_actual_file_name_none(env):
    """Two links to a file outside the paths asked: neither given path is the file itself."""
    c, root = env["client"], env["root"]
    (root / "stacks").mkdir()
    (root / "stacks" / "s.tif").write_bytes(b"s" * 10)
    for name in ("link_1", "link_2"):
        os.symlink(root / "stacks", root / name)
    paths = [str(root / "link_1" / "s.tif"), str(root / "link_2" / "s.tif")]
    found = c.post("/api/files/duplicates", json={"paths": paths}).json()
    assert found == [{"paths": paths, "how": "link", "real": None}]


# ---------------------------------------------------------------------------
# The duplicates the server reports are the ones a run refuses (links)
# or runs (copies), and a copy spanning conditions is reported whole, never resolved
# ---------------------------------------------------------------------------


def _duplicate_dataset(root):
    """Two condition folders: a file linked into the other condition, and a byte-identical
    copy of another file in the other condition."""
    for name in ("A", "B"):
        (root / name).mkdir(parents=True)
    tifffile.imwrite(root / "A" / "s0.tif", blob_2d(0))
    tifffile.imwrite(root / "A" / "s1.tif", blob_2d(1))
    tifffile.imwrite(root / "B" / "s2.tif", blob_2d(2))
    os.symlink(root / "A" / "s0.tif", root / "B" / "linked.tif")
    (root / "B" / "copy.tif").write_bytes((root / "A" / "s1.tif").read_bytes())
    return root


def _run_with_conditions(root, groups, out):
    """``quant2d`` over ``root`` with an experiment's ``groups`` as its conditions."""
    conditions = root.parent / "conditions.json"
    conditions.write_text(json.dumps({"groups": groups}), encoding="utf-8")
    args = ["quant2d", "--input", str(root), "--conditions", str(conditions), "--output", str(out)]
    return CliRunner().invoke(cli, [*args, "--no-overlays", "--no-plots", "--workers", "1"])


def test_the_duplicates_endpoint_calls_links_what_a_run_refuses_and_copies_what_it_runs(tmp_path):
    from gui_data import served

    env = served(tmp_path)
    root = _duplicate_dataset(env["root"] / "gel")
    paths = sorted(str(p) for p in root.rglob("*.tif"))
    found = env["client"].post("/api/files/duplicates", json={"paths": paths}).json()
    by_how = {d["how"]: d for d in found}
    assert sorted(by_how) == ["copy", "link"] and len(found) == 2
    assert by_how["link"]["real"] == str(root / "A" / "s0.tif")  # the file, not its link
    for how, duplicate in by_how.items():
        first, second = duplicate["paths"]
        # the stacks beside the pair, the other link of the file left out of the run
        rest = [p for p in paths if p not in duplicate["paths"] and not p.endswith("linked.tif")]
        groups = [
            {"name": "X", "stacks": [{"path": first}]},
            {"name": "Y", "stacks": [{"path": second}, *({"path": p} for p in rest)]},
        ]
        result = _run_with_conditions(root, groups, tmp_path / f"out {how}")
        if how == "link":  # a linked file is one stack: it cannot be a sample of two conditions
            assert result.exit_code == 2, result.output
            assert " is in both X and Y" in result.output
        else:  # a copy is a file of its own: the run counts it as a sample of its condition
            assert result.exit_code == 0, result.output
            assert len(pd.read_csv(tmp_path / f"out {how}" / "per_file.csv")) == 4


def test_copies_in_different_condition_folders_come_back_whole_with_no_file_chosen(tmp_path):
    from gui_data import served

    env = served(tmp_path)
    day1, day14 = env["root"] / "Day 1", env["root"] / "Day 14"
    day1.mkdir()
    day14.mkdir()
    (day1 / "top3.oib").write_bytes(b"stack-a" * 100)
    (day14 / "new4.oib").write_bytes(b"stack-a" * 100)  # the same bytes under another condition
    (day14 / "new5.oib").write_bytes(b"stack-b" * 100)  # same size, other bytes
    paths = [str(day1 / "top3.oib"), str(day14 / "new4.oib"), str(day14 / "new5.oib")]
    found = env["client"].post("/api/files/duplicates", json={"paths": paths}).json()
    assert found == [{"paths": paths[:2], "how": "copy", "real": None}]


def test_a_copy_group_never_names_a_file_to_keep_however_it_is_linked(tmp_path):
    """Neither file of a copy is more real than the other: the server leaves the choice
    of the condition a copy stays in to the user."""
    from gui_data import served

    env = served(tmp_path)
    root = env["root"] / "gel"
    (root / "A").mkdir(parents=True)
    (root / "B").mkdir()
    for path in (root / "A" / "s.tif", root / "B" / "s.tif"):
        path.write_bytes(b"same" * 50)
    os.symlink(root / "A", root / "C")  # a linked folder: one more way to reach the first copy
    paths = [str(root / "A" / "s.tif"), str(root / "B" / "s.tif"), str(root / "C" / "s.tif")]
    found = env["client"].post("/api/files/duplicates", json={"paths": paths}).json()
    copy = next(d for d in found if d["how"] == "copy")
    assert copy["real"] is None and set(copy["paths"]) == set(paths)


def test_fields_saved_one_file_per_channel_are_found_as_the_run_refuses_them(env):
    """(r19 N5) The run's own rule (`plane_sequence.channel_files`) answers at fill, over every
    file of the experiment: one field in each of two folders is found as the CLI finds them, and
    replicates numbered like channels are not."""
    c, root = env["client"], env["root"]
    paths = []
    for folder, field in (("Ctrl", "Ctrl1"), ("Drug", "Drug1")):
        (root / folder).mkdir()
        for channel in ("C0", "C1"):
            paths.append(str(root / folder / f"{field}_{channel}.tif"))
            tifffile.imwrite(paths[-1], blob_2d(0))
    (root / "Rep").mkdir()
    replicates = [
        str(root / "Rep" / f"Rep_C{n}.tif") for n in (1, 2, 3)
    ]  # one name, numbered tails
    for path in replicates:
        tifffile.imwrite(path, blob_2d(0))
    found = c.post("/api/files/channels", json={"paths": [*paths, *replicates]}).json()
    assert found == [{"paths": paths[:2]}, {"paths": paths[2:]}]
    assert c.post("/api/files/channels", json={"paths": paths[:2]}).json() == []  # one field alone
    assert c.post("/api/files/channels", json={"paths": ["/etc/hosts"]}).status_code == 403
