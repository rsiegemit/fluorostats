"""Files an experiment would count twice (fluorostats.gui.duplicates)."""

from __future__ import annotations

import os

import pytest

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
