"""Tests for fluorostats.run_record: the commit a run records."""

import json
import subprocess
from pathlib import Path

from fluorostats import domains_batch, manifest, run_record, viability_manifest


def test_a_manifest_run_records_its_dataset_folder(tmp_path):
    # r29 walk-huvec L-n: a one-condition run's stacks share only the condition's folder, so the
    # record names the dataset itself; the manifest of any batch driver may carry it
    for fields in (manifest.DEPTH_FIELDS, viability_manifest.FIELDS, domains_batch.FIELDS):
        assert "data_folder" in fields
    nested = {"resolved": {"data_folder": "/data/Gel study", "groups": []}}
    path = run_record.write_run_config(tmp_path, {}, nested, tool="depth")
    assert json.loads(path.read_text(encoding="utf-8"))["data_folder"] == "/data/Gel study"
    path = run_record.write_run_config(tmp_path, {}, {"resolved": {"groups": []}}, tool="depth")
    assert "data_folder" not in json.loads(path.read_text(encoding="utf-8"))


def test_git_commit_is_none_outside_a_checkout_and_flags_local_changes(tmp_path, monkeypatch):
    assert run_record._git_commit(tmp_path) is None  # not a git checkout
    monkeypatch.setattr(run_record.subprocess, "run", _raise(OSError("no git")))
    assert run_record._git_commit(Path(run_record.__file__).parent) is None
    monkeypatch.setattr(
        run_record.subprocess,
        "run",
        lambda args, **kw: subprocess.CompletedProcess(
            args, 0, "M x.py\n" if "status" in args else "abc1234\n"
        ),
    )
    assert run_record._git_commit(tmp_path) == "abc1234-dirty"


def test_a_frozen_engine_records_the_commit_it_was_built_from(tmp_path, monkeypatch):
    # a frozen engine has no checkout to ask git in: the build's commit file names it
    assert run_record._build_commit(tmp_path) is None
    (tmp_path / run_record.BUILD_COMMIT_FILE).write_text("\n", encoding="utf-8")
    assert run_record._build_commit(tmp_path) is None
    (tmp_path / run_record.BUILD_COMMIT_FILE).write_text("abc1234\n", encoding="utf-8")
    assert run_record._build_commit(tmp_path) == "abc1234"
    monkeypatch.setattr(run_record, "_git_commit", lambda _dir: None)
    monkeypatch.setattr(run_record, "_build_commit", lambda _dir: "abc1234")
    assert run_record.environment()["fluorostats_commit"] == "abc1234"


def _raise(exc):
    def run(*args, **kwargs):
        raise exc

    return run
