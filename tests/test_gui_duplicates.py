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
