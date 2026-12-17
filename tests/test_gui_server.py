"""GUI server: settings, local-only security, file browsing, app shell, launcher, CLI."""

from __future__ import annotations

import json
import os
import sys

import pytest

pytest.importorskip("fastapi")

from click.testing import CliRunner  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from fluorostats.cli import cli  # noqa: E402
from fluorostats.gui import app as gui_app  # noqa: E402
from fluorostats.gui import create_app  # noqa: E402
from fluorostats.gui import files as gui_files  # noqa: E402
from fluorostats.gui.files import classify  # noqa: E402
from fluorostats.gui.security import TOKEN_HEADER, confine  # noqa: E402
from fluorostats.gui.settings import GuiSettings  # noqa: E402
from gui_data import make_tree  # noqa: E402


@pytest.fixture
def env(tmp_path):
    root = tmp_path / "data"
    root.mkdir()
    paths = make_tree(root)
    settings = GuiSettings.create([root], tmp_path / "work", static_dir=tmp_path / "static")
    client = TestClient(create_app(settings), base_url="http://localhost")
    client.headers[TOKEN_HEADER] = settings.token
    return {"root": root, "paths": paths, "settings": settings, "client": client}


def test_settings_resolve_roots_and_refuse_missing(tmp_path):
    s = GuiSettings.create(None, tmp_path / "w")
    assert s.roots == (s.roots[0],) and s.roots[0].is_dir()
    assert (tmp_path / "w" / "jobs").is_dir() and s.readable[-1] == tmp_path / "w"
    with pytest.raises(ValueError, match="not found"):
        GuiSettings.create([tmp_path / "nope"])
    # the previews kept in memory follow the settings (a shared test server keeps more)
    assert create_app(s).state.previews.size == 4
    assert create_app(GuiSettings.create(None, tmp_path / "w", previews=9)).state.previews.size == 9


def test_fit_serves_the_engines_defaults_rule(env):
    c = env["client"]
    windows = [[0, 100], [0, 200], "full"]
    stack = {"shape": [1, 13, 64, 64], "voxel_size_um": [5, 1, 1]}  # 60 µm deep
    body = {"values": {"auc_windows_um": windows, "n_surface": 10}, "stacks": [stack]}
    r = c.post("/api/fit", json=body)
    assert r.status_code == 200, r.text
    # its own surface slices reach 45 µm: no window ending inside them
    fitted = {"auc_windows_um": [[0, 60], "full"], "n_surface": 10}
    assert r.json() == {"values": fitted, "reference_um": [45.0]}
    kept = {"values": {"auc_windows_um": windows}, "stacks": [stack], "given": ["auc_windows_um"]}
    assert c.post("/api/fit", json=kept).json() == {
        "values": {"auc_windows_um": windows},
        "reference_um": [10.0],
    }
    small = {"shape": [1, 4, 128, 128], "voxel_size_um": [2, 0.1, 0.1]}
    sizes = c.post("/api/fit", json={"values": {"min_diameter_um": 20}, "stacks": [small]})
    assert sizes.json() == {"values": {"min_diameter_um": 0.8}, "reference_um": []}
    odd = {"values": {}, "stacks": [{"shape": [1], "voxel_size_um": [1]}]}
    assert c.post("/api/fit", json=odd).status_code == 422
    # nothing to fit to is said, never the values handed back as if fitted (r38 app-real N1)
    none = c.post("/api/fit", json={"values": {"auc_windows_um": windows}, "stacks": []})
    assert none.status_code == 422 and "no stack" in none.json()["detail"]
    flat = {"shape": [1, 1, 64, 64], "voxel_size_um": [5, 1, 1]}  # one plane: no depth
    deep = {"shape": [1, 13, 64, 64], "voxel_size_um": [5, 1, 1]}
    both = {"values": {"auc_windows_um": windows, "n_surface": 10}, "stacks": [flat, deep]}
    assert c.post("/api/fit", json=both).json()["values"]["auc_windows_um"] == [[0, 60], "full"]


def test_api_needs_token_and_local_host(env):
    s, c = env["settings"], env["client"]
    anon = TestClient(c.app, base_url="http://localhost")
    assert anon.get("/api/health").status_code == 401
    assert anon.get("/api/health", headers={TOKEN_HEADER: "wrong"}).status_code == 401
    assert TestClient(c.app, base_url="http://evil.example").get("/api/health").status_code == 403
    from fluorostats.gui.security import _host_ok

    assert _host_ok("[::1]:8000") and _host_ok("[::1]") and _host_ok("127.0.0.1:5")
    assert not _host_ok("localhost.evil.example") and not _host_ok("")
    assert anon.get("/?token=wrong").status_code == 403
    r = anon.get(f"/?token={s.token}", follow_redirects=False)
    assert r.status_code == 303 and r.headers["set-cookie"].startswith("fs_token_80=")
    assert "samesite=strict" in r.headers["set-cookie"].lower()
    assert anon.get("/api/health").json()["status"] == "ok"  # the cookie now authorises


def test_help_is_the_package_home_page(env, monkeypatch):
    from importlib import metadata

    help_url = env["client"].get("/api/health").json()["help"]
    assert help_url.startswith("https://")

    class Meta:
        def __init__(self, urls):
            self.urls = urls

        def get_all(self, name):
            return self.urls

    monkeypatch.setattr(metadata, "metadata", lambda name: Meta(["Issues, https://x/i"]))
    assert gui_app.help_url() == ""
    monkeypatch.setattr(metadata, "metadata", lambda name: Meta(None))
    assert gui_app.help_url() == ""

    def missing(name):
        raise metadata.PackageNotFoundError(name)

    monkeypatch.setattr(metadata, "metadata", missing)
    assert gui_app.help_url() == ""


def test_token_cookie_is_per_port(env):
    """Browsers share cookies across ports: two GUIs at once must not clobber each other."""
    s, app = env["settings"], env["client"].app
    first = TestClient(app, base_url="http://localhost:8123")
    r = first.get(f"/?token={s.token}", follow_redirects=False)
    assert r.headers["set-cookie"].startswith("fs_token_8123=")
    assert first.get("/api/health").status_code == 200
    other = TestClient(app, base_url="http://localhost:9000", cookies={"fs_token_8123": s.token})
    assert other.get("/api/health").status_code == 401  # another port's cookie is not ours
    legacy = TestClient(app, base_url="http://localhost:8123", cookies={"fs_token": s.token})
    assert legacy.get("/api/health").status_code == 401


def test_cross_site_writes_are_refused(env):
    c = env["client"]  # http://localhost, port 80
    body = {"kind": "domains", "manifest": {"groups": []}}

    def post(**headers):
        return c.post("/api/manifests/validate", json=body, headers=headers).status_code

    assert post() == 200
    assert post(**{"Sec-Fetch-Site": "same-origin"}) == 200
    assert post(**{"Sec-Fetch-Site": "none"}) == 200
    assert post(**{"Sec-Fetch-Site": "cross-site"}) == 403
    assert post(**{"Sec-Fetch-Site": "same-site"}) == 403  # another port of localhost
    assert post(Origin="http://localhost") == 200
    assert post(Origin="http://127.0.0.1:80") == 200
    assert post(Origin="http://[::1]") == 200
    assert post(Origin="http://localhost:5173") == 403  # another local app
    assert post(Origin="https://evil.example") == 403
    assert post(Origin="null") == 403
    assert post(Origin="http://localhost:notaport") == 403
    # reads are not refused (a cross-site page cannot read the answer anyway)
    assert c.get("/api/health", headers={"Sec-Fetch-Site": "cross-site"}).status_code == 200


def test_a_symlink_out_of_a_root_is_refused(env, tmp_path):
    secret = tmp_path / "secret"
    secret.mkdir()
    (secret / "key.txt").write_text("x")
    os.symlink(secret, env["root"] / "escape")
    c = env["client"]
    assert c.get("/api/files", params={"path": str(env["root"] / "escape")}).status_code == 403
    r = c.get("/api/raw", params={"path": str(env["root"] / "escape" / "key.txt")})
    assert r.status_code == 403


def test_confine_refuses_paths_outside_roots(env, tmp_path):
    from fastapi import HTTPException

    allowed = env["settings"].readable
    assert confine(env["paths"]["a1"], allowed).name == "a1.tif"
    with pytest.raises(HTTPException) as e:
        confine(tmp_path / "elsewhere", allowed)
    assert e.value.status_code == 403
    # it names the folder refused and the folders that may be read, and how to read it
    said = e.value.detail
    assert "“elsewhere”" in said and f"“{env['root'].name}”" in said
    assert "--root" in said and "Open Folder" not in said  # the browser build grants nothing
    loop = env["root"] / "loop"
    os.symlink(loop, loop)
    assert confine(loop, allowed) == loop  # a loop stays inside the root; reading it fails later
    with pytest.raises(HTTPException) as e:
        confine("bad\x00path", allowed)
    assert e.value.status_code == 400
    assert env["client"].get("/api/files", params={"path": str(tmp_path)}).status_code == 403


def test_files_flags_label_images_and_the_image_each_labels(env):
    import numpy as np
    import tifffile

    c, root = env["client"], env["root"]
    folder = root / "masks"
    folder.mkdir()
    mask = np.zeros((4, 32, 32), np.uint8)
    mask[:, 4:20, 4:20] = 255
    tifffile.imwrite(folder / "X 1 mask.tif", mask)  # beside the image it labels
    tifffile.imwrite(folder / "X 1.tif", np.full((4, 32, 32), 9, np.uint16))
    tifffile.imwrite(folder / "X 2 mask.tif", mask)  # alone: a sample unless the run says
    listing = c.get("/api/files", params={"path": str(folder)}).json()
    by = {e["name"]: (e["labels"], e["label_of"]) for e in listing["entries"]}
    assert by == {
        "X 1 mask.tif": (True, str(folder / "X 1.tif")),
        "X 1.tif": (False, None),
        "X 2 mask.tif": (True, None),
    }


def test_files_flags_the_planes_of_stacks_saved_plane_by_plane_beside_other_images(env):
    """A folder of planes only is one input, listed as a volume; planes beside another image are
    read by no run as samples, so the listing says whose planes they are and the fill leaves them out."""
    import numpy as np
    import tifffile

    c, root = env["client"], env["root"]
    only, mixed = root / "only planes", root / "planes and a picture"
    for folder in (only, mixed):
        folder.mkdir()
        for stack in ("Series001", "Series002"):
            for z in range(2):
                tifffile.imwrite(folder / f"{stack}_z{z:02d}_ch00.tif", np.zeros((8, 8), np.uint16))
    tifffile.imwrite(mixed / "overview.tif", np.zeros((8, 8), np.uint16))
    flagged = {
        folder.name: {
            e["name"]: e["plane_of"]
            for e in c.get("/api/files", params={"path": str(folder)}).json()["entries"]
        }
        for folder in (only, mixed)
    }
    assert set(flagged["only planes"].values()) == {None}
    assert flagged["planes and a picture"] == {
        "overview.tif": None,
        **{f"{s}_z{z:02d}_ch00.tif": s for s in ("Series001", "Series002") for z in range(2)},
    }
    top = {e["name"]: e for e in c.get("/api/files", params={"path": str(root)}).json()["entries"]}
    assert [
        (top[n]["kind"], top[n]["stacks"]) for n in ("only planes", "planes and a picture")
    ] == [
        ("volume", 2),
        ("folder", 1),
    ]  # a folder of several stacks' planes says how many: a folder of stacks, not a stack


def test_files_lists_and_classifies(env, monkeypatch):
    c, root = env["client"], env["root"]
    (root / ".hidden").write_text("x")
    (root / "notes.txt").write_text("x")
    (root / "other.json").write_text("[1, 2]")
    (root / "broken.json").write_text("{")
    (root / "s.oif").write_text("x")
    (root / "s.oif.files").mkdir()
    (root / "__pycache__").mkdir()
    (root / "__MACOSX").mkdir()
    (root / "Viewer.app" / "Contents").mkdir(parents=True)  # an application, not data
    (root / "Plugin.bundle").mkdir()
    os.symlink(root / "missing", root / "dangling")
    (root / "blank MIP.png").write_bytes((root / "image.png").read_bytes())
    # an OIF copied without its data folder cannot be opened: the picture of its name is
    # a sample, never its copy (r15 quant walk G-new-1)
    (root / "lone.oif").write_text("x")
    (root / "lone.png").write_bytes((root / "image.png").read_bytes())
    listing = c.get("/api/files", params={"path": str(root)}).json()
    kinds = {e["name"]: e["kind"] for e in listing["entries"]}
    assert listing["parent"] is None
    assert kinds["A"] == "folder" and kinds["run1"] == "run"
    assert kinds["blank.tif"] == "volume" and kinds["image.png"] == "image"
    # a PNG named after a raw stack beside it is its preview: no analysis reads it (M4);
    # one named otherwise is a sample, whatever lies beside it (r14 walk-4 G1)
    derived = {e["name"]: e["derived_from"] for e in listing["entries"] if e["derived"]}
    assert derived == {"blank MIP.png": "blank.tif"}
    assert kinds["experiment.json"] == "manifest" and kinds["other.json"] == "other"
    assert kinds["broken.json"] == "other" and kinds["notes.txt"] == "other"
    assert ".hidden" not in kinds and "s.oif.files" not in kinds and "dangling" not in kinds
    # folders a tool or a system leaves (a Python cache, an unzipped archive's resource forks) hold no data
    assert "__pycache__" not in kinds and "__MACOSX" not in kinds
    assert "Viewer.app" not in kinds and "Plugin.bundle" not in kinds
    names = [e["name"] for e in listing["entries"]]
    assert names.index("run1") < names.index("blank.tif")  # folders first
    sub = c.get("/api/files", params={"path": str(root / "A")}).json()
    assert sub["parent"] == str(root)
    not_folder = c.get("/api/files", params={"path": env["paths"]["a1"]})
    assert not_folder.status_code == 404 and "is not a folder" in not_folder.json()["detail"]
    gone = c.get("/api/files", params={"path": str(root / "gone")})
    assert gone.status_code == 404 and gone.json()["detail"].endswith("gone does not exist")
    assert c.get("/api/roots").json()["roots"] == [str(root)]
    assert c.get("/api/roots").json()["start"] == str(root)
    assert listing["in_run"] is False
    run = c.get("/api/files", params={"path": str(root / "run1")}).json()
    assert run["in_run"] is True
    # what a folder is by its own listing: how a chosen folder opens when its parent may not be read
    assert run["kind"] == "run" and listing["kind"] == "folder"


def test_files_says_when_the_system_refuses_a_folder(env, monkeypatch):
    """A folder the system will not let the engine read (macOS privacy settings) answers
    403 with a reason of its own, not "is not a folder"."""

    def refuse(*_args):
        raise PermissionError(1, "Operation not permitted")

    monkeypatch.setattr(gui_files, "list_folder", refuse)
    res = env["client"].get("/api/files", params={"path": str(env["root"])})
    assert res.status_code == 403
    detail = res.json()["detail"]
    assert detail["reason"] == "permission"
    assert detail["message"].endswith("could not be read: Operation not permitted")


def test_in_run_looks_up_to_the_run_but_not_past_the_root(tmp_path):
    from fluorostats.gui.files import RUN_DEPTH, RUN_RECORD, in_run

    run = tmp_path / "run"
    deep = run.joinpath(*["sub"] * (RUN_DEPTH + 1))
    deep.mkdir(parents=True)
    (run / RUN_RECORD).write_text("{}")
    assert in_run(run / "sub", (tmp_path,))
    assert not in_run(deep, (tmp_path,))  # too far below the run
    assert not in_run(run / "sub", (run / "sub",))  # the run is above the allowed folder


def test_browsing_starts_in_documents_not_the_whole_home(tmp_path, monkeypatch):
    from fluorostats.gui.files import start_folder

    home = tmp_path.resolve()
    assert start_folder((home,), home) == home  # no Documents folder
    (home / "Documents").mkdir()
    assert start_folder((home,), home) == home / "Documents"
    other = home / "data"
    assert start_folder((other, home), home) == other
    monkeypatch.setenv("HOME", str(home))
    assert start_folder((home,), platform="darwin") == home / "Documents"


def test_browsing_starts_in_the_linux_desktops_own_documents_folder(tmp_path):
    from fluorostats.gui.files import documents_folder, start_folder

    home = tmp_path.resolve()
    (home / "Documents").mkdir()
    # no user-dirs.dirs, or one without the documents line: the usual name
    assert documents_folder(home, "linux", {}) == home / "Documents"
    config = home / ".config"
    config.mkdir()
    (config / "user-dirs.dirs").write_text('XDG_DESKTOP_DIR="$HOME/Desktop"\n')
    assert documents_folder(home, "linux", {}) == home / "Documents"
    # a German desktop's folder, read from the default config place and from XDG_CONFIG_HOME
    (home / "Dokumente").mkdir()
    lines = '# written by xdg-user-dirs-update\nXDG_DOCUMENTS_DIR="$HOME/Dokumente"\n'
    (config / "user-dirs.dirs").write_text(lines)
    assert start_folder((home,), home, "linux", {}) == home / "Dokumente"
    elsewhere = home / "cfg"
    elsewhere.mkdir()
    (elsewhere / "user-dirs.dirs").write_text(f'XDG_DOCUMENTS_DIR="{home / "Docs"}"\n')
    assert documents_folder(home, "linux", {"XDG_CONFIG_HOME": str(elsewhere)}) == home / "Docs"
    # unreadable: the usual name; and macOS never reads it
    (config / "user-dirs.dirs").write_bytes(b"\xff\xfe")
    assert documents_folder(home, "linux", {}) == home / "Documents"
    assert documents_folder(home, "darwin", {}) == home / "Documents"


def test_network_volumes_are_listed_by_name_without_being_read(tmp_path, monkeypatch):
    from fluorostats.gui import files

    share = tmp_path / "share"
    share.mkdir()
    (share / "x.tif").write_text("x")
    monkeypatch.setattr(files, "mount_table", lambda: [(str(share), "nfs"), ("/", "apfs")])
    read = []
    monkeypatch.setattr(files, "classify", lambda p: read.append(p) or ("other", None, None))
    listing = files.list_folder(tmp_path, (tmp_path,))
    assert [(e.name, e.kind, e.modified) for e in listing.entries] == [("share", "folder", 0.0)]
    assert read == [tmp_path]  # only the folder listed (its own kind), never the share
    # marked, so a fill that reads sub-folders on its own never opens it unasked
    assert listing.entries[0].network


def test_mount_tables_are_read_without_touching_volumes(tmp_path, monkeypatch):
    from fluorostats.gui import files

    linux = "srv:/x /mnt/my\\040share nfs4 rw 0 0\n/dev/sda1 / ext4 rw 0 0\nbad\n"
    assert files.parse_proc_mounts(linux) == [("/mnt/my share", "nfs4"), ("/", "ext4")]
    mac = (
        "/dev/disk3s1s1 on / (apfs, sealed, local, read-only, journaled)\n"
        "OrbStack:/OrbStack on /Users/me/Orb Stack (nfs, nodev, nosuid)\n"
        "nonsense\n"
    )
    assert files.parse_bsd_mount(mac) == [("/", "apfs"), ("/Users/me/Orb Stack", "nfs")]

    proc = tmp_path / "mounts"
    proc.write_text(linux)
    monkeypatch.setattr(files, "PROC_MOUNTS", proc)
    assert files.network_mounts() == frozenset({"/mnt/my share"})
    monkeypatch.setattr(files, "PROC_MOUNTS", tmp_path / "none")
    assert files.mount_table("freebsd") == []
    # Windows: every drive letter, a mapped network drive by its drive type
    types = {"C:\\": 3, "Z:\\": files.DRIVE_REMOTE}
    drives = files.windows_drives(0b10000000000000000000000101, lambda root: types.get(root, 2))
    assert drives == [("A:\\", "local"), ("C:\\", "local"), ("Z:\\", "remote")]
    monkeypatch.setattr(files, "_windows_mounts", lambda: drives)
    assert files.mount_table("win32") == drives
    assert "remote" in files.NETWORK_FS

    class Done:
        stdout = mac

    monkeypatch.setattr(files.subprocess, "run", lambda *a, **k: Done())
    assert files.mount_table("darwin")[1] == ("/Users/me/Orb Stack", "nfs")

    def fail(*a, **k):
        raise OSError("no mount")

    monkeypatch.setattr(files.subprocess, "run", fail)
    assert files.mount_table("darwin") == []


def test_classify_reader_missing_directory_formats_and_big_json(env, monkeypatch):
    from fluorostats import io as fio

    root = env["root"]
    monkeypatch.setattr("importlib.util.find_spec", lambda name: None)
    assert classify(root / "x.czi") == ("volume", fio.FORMATS[".czi"].description, "czifile")
    big = root / "big.json"
    big.write_text(json.dumps({"groups": [], "pad": "x" * 2_100_000}))
    assert classify(big)[0] == "other"
    # a run's record opens its results, a statistics run's too (it may list groups): never as an experiment
    run = root / "stats_run"
    run.mkdir()
    (run / "run_config.json").write_text(json.dumps({"tool": "stats", "groups": []}))
    (run / "copy.json").write_text(json.dumps({"tool": "stats", "groups": []}))
    (run / "manifest.json").write_text(json.dumps({"groups": []}))
    (root / "loose.json").write_text(json.dumps({"tool": "stats"}))
    (root / "broken.json").write_text("[1, 2]")
    assert classify(run / "run_config.json")[0] == "run"
    assert classify(run / "copy.json")[0] == "run"
    assert classify(run / "manifest.json")[0] == "manifest"
    assert classify(root / "loose.json")[0] == "other"
    assert classify(root / "broken.json")[0] == "other"

    class Fake:
        description = "Fake export"

        @staticmethod
        def probe(p):
            return p.name == "A"

    monkeypatch.setattr(fio, "DIRECTORY_FORMATS", (Fake,))
    assert classify(root / "A") == ("volume", "Fake export", None)


def test_formats_lists_every_readable_suffix_with_its_reader(env, monkeypatch):
    from fluorostats import io as fio

    formats = {f["name"]: f for f in env["client"].get("/api/formats").json()}
    assert sorted(e for f in formats.values() for e in f["extensions"]) == sorted(fio.FORMATS)
    tiff = formats["TIFF / OME-TIFF"]
    assert tiff["extensions"] == [".tif", ".tiff"] and tiff["reader"] is None
    assert tiff["install"] is None and not tiff["reader_missing"]
    czi = formats[fio.FORMATS[".czi"].description]
    assert (czi["reader"], czi["extra"], czi["install"]) == (
        "czifile",
        "zeiss",
        "pip install czifile",
    )
    monkeypatch.setattr("importlib.util.find_spec", lambda name: None)
    missing = {f["name"]: f["reader_missing"] for f in env["client"].get("/api/formats").json()}
    assert missing[czi["name"]] and not missing["PNG"]


def test_catalog_says_which_analyses_take_a_blank_preview_and_test_what():
    from fluorostats import domains_batch, viability_batch
    from fluorostats.gui.catalog import catalog

    by_id = {a.id: a for a in catalog()}
    assert {i for i, a in by_id.items() if a.uses_blank} == {"domains", "depth"}
    assert all(a.previewable for a in by_id.values())
    assert by_id["domains"].tested_metrics == list(domains_batch.CONTRAST_METRICS)
    assert by_id["viability"].tested_metrics == list(viability_batch.CONTRAST_METRICS)
    assert by_id["depth"].tested_metrics == ["auc_normalized", "lambda_um"]
    assert "n_branches" not in by_id["quant3d"].tested_metrics
    # the manifest keys each driver accepts, so the interface can tell manifests apart; how
    # a run reads its files goes as its job options (r14 ood N2)
    from fluorostats.manifest import RUN_FIELDS

    def form(fields):
        return [f for f in fields if f not in RUN_FIELDS]

    assert by_id["domains"].manifest_fields == form(domains_batch.FIELDS)
    assert by_id["viability"].manifest_fields == form(viability_batch.FIELDS)
    assert {"auc_windows_um", "reducer"} <= set(by_id["depth"].manifest_fields)
    assert by_id["quant3d"].manifest_fields == []
    # a viability group takes a colour for its box plots, never a blank
    assert by_id["viability"].group_fields == ["name", "color", "color_chosen", "control", "stacks"]
    assert "background" in by_id["depth"].group_fields and "color" in by_id["domains"].group_fields
    assert "area_fraction" in by_id["quant2d"].tested_metrics
    # each opt-in setting's measures, for the board to show when a run turned it on
    from fluorostats.report import OPTIONAL_METRICS

    spread = by_id["quant2d"].optional_metrics
    assert spread["point_pattern"] == OPTIONAL_METRICS["point_pattern"]
    assert spread["object_homogeneity"] == ["object_centroid_gini", "object_centroid_cv"]
    # a counting run's counts lead its board too (pvalues.csv tests only the network/coverage set)
    counts = by_id["quant3d"].optional_metrics["count_objects"]
    assert counts == ["n_objects", "object_density_per_mm3", "median_eq_diameter_um"]
    names = {p.name for p in by_id["quant2d"].params}
    assert set(spread) <= names and by_id["depth"].optional_metrics == {}
    surface = {p.name: p for p in by_id["depth"].params}["surface"]
    assert surface.default == "first_slice" and surface.choices == ["first_slice", "detect"]


def test_catalog_says_where_each_setting_goes_in_a_manifest_and_a_preview():
    from fluorostats import domains_batch, viability_batch
    from fluorostats.gui.catalog import catalog
    from fluorostats.gui.preview import DepthIn, preview_fields
    from fluorostats.gui.routes import get_analyses

    by_id = {a.id: {p.name: p.group for p in a.params} for a in catalog()}
    # the nested manifest objects are the drivers' own lists
    assert {n for n, g in by_id["domains"].items() if g == "params"} == set(
        domains_batch.PARAM_FIELDS
    )
    # every seg field but the manifest-only pixel size its µm setting stands for
    assert {n for n, g in by_id["viability"].items() if g == "seg"} == set(
        viability_batch.SEG_FIELDS
    ) - {"min_size"}
    assert not any(by_id["depth"].values()) and not any(by_id["quant3d"].values())
    # the preview's settings are its request model's fields, without the stack and its blank(s)
    served = {a.id: a.preview_fields for a in get_analyses()}
    assert served["depth"] == [
        f for f in DepthIn.model_fields if f not in ("path", "blank", "blanks")
    ]
    assert "params" in served["domains"] and "measure_skeleton" in served["quant3d"]
    assert preview_fields("nope") == []


def test_catalog_settings_for_depth_windows_and_viability_counting():
    import inspect

    from fluorostats import viability, viability_batch
    from fluorostats.gui.catalog import GUI_AUC_WINDOWS, catalog
    from fluorostats.gui.preview import DepthIn
    from fluorostats.manifest import window_problems

    by_id = {a.id: {p.name: p for p in a.params} for a in catalog()}
    # every slice average in words, as the Record says it (r13 walk-6 L10)
    reducer = by_id["depth"]["reducer"]
    assert reducer.choice_labels == {c: c.capitalize() for c in reducer.choices}
    windows = by_id["depth"]["auc_windows_um"]
    # one default for the Experiment form and the live preview, and a valid one
    assert windows.kind == "windows" and windows.default == GUI_AUC_WINDOWS
    assert DepthIn(path="x").windows == GUI_AUC_WINDOWS and window_problems(GUI_AUC_WINDOWS) == []
    via = by_id["viability"]
    assert via["count_method"].default == viability_batch.DEFAULT_COUNT_METHOD == "all"
    assert via["count_method"].choices == list(viability_batch.COUNT_MODES)
    # short enough to show whole in the inspector's select (r10 walk review)
    assert (via["count_method"].choice_labels or {})["all"] == "All, with consensus"
    # the seg defaults the driver uses when a manifest leaves them out (viability._mask's)
    used = inspect.signature(viability._mask).parameters
    for name in ("threshold_scale", "opening"):
        assert via[name].default == used[name].default
    # one place per setting: Sensitivity and the size limit are first settings here as in the quant analyses (design r2 N2)
    assert (
        via["opening"].advanced
        and not via["threshold_scale"].advanced
        and not via["min_diameter_um"].advanced
    )
    assert set(viability_batch.SEG_FIELDS) - {"min_size"} <= set(via)
    assert via["min_diameter_um"].default == viability.AREA_MIN_DIAMETER_UM
    # the depth settings: off when a manifest leaves them out, "off" standing for null
    assert via["depth_profile"].kind == "boolean" and via["depth_profile"].default is False
    att = via["attenuation_correction"]
    assert att.default == "off" and att.choices == ["off", *viability.ATTENUATION_REFERENCES]
    assert set(att.choice_labels or {}) == set(att.choices) and "Changes results" in att.help


def test_catalog_depth_and_domains_run_settings_are_the_drivers_defaults():
    import inspect

    from fluorostats import depth_batch, domains, domains_batch
    from fluorostats.gui.catalog import catalog

    by_id = {a.id: {p.name: p for p in a.params} for a in catalog()}
    depth = by_id["depth"]
    for name in ("signal_label", "fit_offset", "fit_r2_threshold", "parametric"):
        assert depth[name].default == depth_batch.DEFAULTS[name] and name in by_id["depth"]
    assert "parametric" in depth["parametric"].label
    dom = by_id["domains"]
    for name in ("downsample_xy", "large_diameter_um", "figures"):
        assert dom[name].default == domains_batch.DEFAULTS[name]
    smooth = inspect.signature(domains.segment_domains).parameters["smooth_sigma_um"].default
    assert dom["smooth_sigma_um"].default == list(smooth) and dom["smooth_sigma_um"].count == 3


@pytest.mark.parametrize("kind", ["quant2d", "quant3d"])
def test_catalog_object_count_settings_come_from_the_cli(kind):
    from fluorostats.gui.catalog import catalog, click_defaults
    from fluorostats.gui.jobs import option_args

    params = {p.name: p for a in catalog() if a.id == kind for p in a.params}
    count, split = params["count_objects"], params["split_min_distance_um"]
    assert count.kind == "boolean" and count.default is False and not count.advanced
    assert split.kind == "number" and split.default == click_defaults(kind)["split_min_distance_um"]
    assert (split.min, split.max, split.step, split.unit) == (0.0, 30.0, 0.5, "µm")
    assert option_args(kind, {"count_objects": True, "split_min_distance_um": 6.0}) == [
        "--count-objects",
        "--split-min-distance-um",
        "6.0",
    ]


def test_spa_serves_built_interface_and_not_built_page(env, tmp_path):
    c, static = env["client"], env["settings"].static_dir
    assert "not built" in c.get("/").text
    (static / "assets").mkdir(parents=True)
    (static / "index.html").write_text("<html>app</html>")
    (static / "assets" / "a.js").write_text("js")
    (static / "favicon.svg").write_text("<svg/>")
    c2 = TestClient(create_app(env["settings"]), base_url="http://localhost")
    c2.headers[TOKEN_HEADER] = env["settings"].token
    assert c2.get("/viewer/anything").text == "<html>app</html>"
    assert c2.get("/assets/a.js").text == "js"
    assert c2.get("/favicon.svg").text == "<svg/>"
    assert c2.get("/api/nope").status_code == 404
    (tmp_path / "secret.txt").write_text("secret")
    for attempt in (
        "/..%2Fsecret.txt",
        "/%2e%2e/secret.txt",
        f"/{tmp_path}/secret.txt",
        "/%00",
    ):
        assert c2.get(attempt).text == "<html>app</html>", attempt
    assert c2.get("/assets/..%2F..%2Fsecret.txt").text != "secret"  # the mount refuses it


def test_static_files_are_served_through_a_symlinked_install(env, tmp_path):
    """site-packages under a symlink (conda, Homebrew): root files still load."""
    real = tmp_path / "real_static"
    real.mkdir()
    (real / "index.html").write_text("<html>app</html>")
    (real / "favicon.svg").write_text("<svg/>")
    (tmp_path / "link").symlink_to(real)
    s = GuiSettings.create([env["root"]], tmp_path / "work", static_dir=tmp_path / "link")
    c = TestClient(create_app(s), base_url="http://localhost")
    assert c.get("/favicon.svg").text == "<svg/>"
    assert c.get("/viewer").text == "<html>app</html>"


def test_serve_opens_browser_with_token(env, monkeypatch):
    calls = {}
    monkeypatch.setattr("uvicorn.run", lambda app, **kw: calls.update(kw))

    class Timer:
        def __init__(self, delay, fn, args):
            calls["url"] = args[0]

        def start(self):
            calls["started"] = True

    monkeypatch.setattr(gui_app.threading, "Timer", Timer)
    gui_app.serve(env["settings"], port=0)
    assert calls["host"] == "127.0.0.1" and calls["port"] > 0 and calls["started"]
    assert calls["url"].endswith(f"?token={env['settings'].token}")
    calls.clear()
    gui_app.serve(env["settings"], port=8765, open_browser=False)
    assert calls["port"] == 8765 and "url" not in calls


def test_cli_gui_command(tmp_path, monkeypatch):
    seen = {}
    monkeypatch.setattr(
        "fluorostats.gui.serve",
        lambda s, port, open_browser: seen.update(s=s, port=port, ob=open_browser),
    )
    r = CliRunner().invoke(
        cli,
        [
            "gui",
            "--root",
            str(tmp_path),
            "--port",
            "9000",
            "--no-browser",
            "--workdir",
            str(tmp_path / "w"),
        ],
    )
    assert r.exit_code == 0, r.output
    assert seen["port"] == 9000 and seen["ob"] is False and seen["s"].roots == (tmp_path.resolve(),)
    assert seen["s"].max_jobs == GuiSettings.max_jobs == 1  # unchanged unless asked
    w = str(tmp_path / "w")
    r = CliRunner().invoke(cli, ["gui", "--no-browser", "--workdir", w, "--max-jobs", "3"])
    assert r.exit_code == 0, r.output
    assert seen["s"].max_jobs == 3
    assert seen["s"].previews == GuiSettings.previews  # unchanged unless asked
    r = CliRunner().invoke(cli, ["gui", "--no-browser", "--workdir", w, "--previews", "12"])
    assert r.exit_code == 0, r.output
    assert seen["s"].previews == 12
    r = CliRunner().invoke(cli, ["gui", "--no-browser", "--previews", "0"])
    assert r.exit_code == 2
    r = CliRunner().invoke(cli, ["gui", "--no-browser", "--max-jobs", "0"])
    assert r.exit_code == 2
    monkeypatch.setitem(sys.modules, "fluorostats.gui", None)
    r = CliRunner().invoke(cli, ["gui", "--no-browser"])
    from fluorostats.backend import install_extra

    assert r.exit_code == 1 and install_extra("gui") in r.output


def test_gui_help_names_the_default_workdir_the_interface_uses():
    """The help text states the workdir itself (the gui extra may be absent), so it is held here."""
    from pathlib import Path

    from fluorostats.gui.settings import DEFAULT_WORKDIR

    shown = "~/" + DEFAULT_WORKDIR.relative_to(Path.home()).as_posix()
    help_text = CliRunner().invoke(cli, ["gui", "--help"], terminal_width=200).output
    assert f"default: {shown}" in " ".join(help_text.split())


def test_every_table_an_analysis_writes_is_named_in_words():
    # the interface names a run's tables by these, never by their file names
    from fluorostats.gui.catalog import in_images
    from fluorostats.gui.routes import get_analyses

    named: dict[str, str] = {}
    for a in get_analyses():
        assert set(a.output_labels) == set(a.outputs), a.id
        for role, file in a.outputs.items():
            words = a.output_labels[role]
            assert words and words != file and "_" not in words, (a.id, role)
            # one file name, one name in words, whichever analysis wrote it (a 2D analysis
            # says "image" where a 3D one says "stack")
            assert in_images(named.setdefault(file, words)) == in_images(words), file


def test_the_catalog_says_what_each_analysis_does_by_flags_not_by_id(env):
    """What the interface branches on (windows, surface, planes, blank check, outlined classes) comes from the catalog."""
    from fluorostats.gui.catalog import catalog

    flags = {
        a.id: (a.fits_windows, a.surface_check, a.planes, a.blank_check, a.found_classes)
        for a in catalog()
    }
    assert flags == {
        "quant3d": (False, False, "3d", False, ["found"]),
        "quant2d": (False, False, "2d", False, ["found"]),
        "viability": (False, False, None, False, ["live", "dead"]),
        "depth": (True, True, "3d", True, ["found"]),
        "domains": (False, False, "3d", False, ["found"]),
    }
    served = {a["id"]: a for a in env["client"].get("/api/analyses").json()}
    assert served["viability"]["found_classes"] == ["live", "dead"]
    assert served["quant2d"]["planes"] == "2d"
    assert served["viability"]["planes"] is None  # single images and z-stacks alike


def test_the_interfaces_catalog_fixture_is_what_the_server_serves():
    """gui/src/test/catalog.json: the catalog the interface's unit tests build requests from."""
    from pathlib import Path

    from fluorostats.gui.routes import get_analyses

    keys = (
        "id",
        "input",
        "uses_blank",
        "previewable",
        "manifest_fields",
        "group_fields",
        "roles",
        "outputs",
        "output_labels",
        "blank_is_dye",
        "several_blanks",
        "extras_unmeasured",
        "stack_figures",
        "fits_field_scale",
        "checks_live_dead",
        "fits_windows",
        "surface_check",
        "planes",
        "blank_check",
        "found_classes",
        "trend_min_groups",
        "test_limits",
        "tested_metrics",
        "secondary_metrics",
        "secondary_built_in",
        "saves_labels",
        "general",
    )
    served = [
        {
            **{k: getattr(a, k) for k in keys},
            "preview_fields": a.preview_fields,
            "params": [{"name": p.name, "group": p.group, "invert": p.invert} for p in a.params],
        }
        for a in get_analyses()
    ]
    fixture = Path(__file__).parents[1] / "gui" / "src" / "test" / "catalog.json"
    assert json.loads(fixture.read_text()) == served


def _catalog_labels() -> list[dict]:
    from fluorostats.gui.routes import get_analyses, get_commands

    return [
        {
            "id": a.id,
            "title": a.title,
            "params": [
                {
                    "name": p.name,
                    "label": p.label,
                    "kind": p.kind,
                    "invert": p.invert,
                    "flag": p.flag,
                    "advanced": p.advanced,
                    **({"needs": p.needs} if p.needs else {}),
                }
                for p in a.params
            ],
        }
        for a in [*get_analyses(), *get_commands()]
    ]


def test_the_interfaces_catalog_labels_fixture_is_what_the_server_serves():
    """gui/src/test/catalogLabels.json: every setting's label and switch sense, from which the
    record must label a run (record.test.ts forbids a second name for any of them)."""
    from pathlib import Path

    fixture = Path(__file__).parents[1] / "gui" / "src" / "test" / "catalogLabels.json"
    assert json.loads(fixture.read_text(encoding="utf-8")) == _catalog_labels()


def test_an_analysis_of_single_2d_images_calls_its_samples_images():
    # hardcoded r13 L-q: its tables and its "at once" setting say images, a z-stack analysis's stacks
    from fluorostats.gui.catalog import catalog, in_images

    by_planes = {a.planes: a for a in catalog() if a.general}
    flat, stacks = by_planes["2d"], by_planes["3d"]
    assert flat.output_labels["per_sample"] == "Per image"
    assert stacks.output_labels["per_sample"] == "Per stack"
    workers = next(p for p in flat.params if p.name == "workers")
    assert workers.label == "Images at once" and "stacks" not in workers.help
    assert in_images("Stacks not measured, two stacks at once") == (
        "Images not measured, two images at once"
    )


def test_the_2d_threshold_says_which_suits_separate_objects():
    # r14 paper L5: the 2D default (Li) stays the CLI's; where it is chosen, the help says Otsu suits nuclei
    from fluorostats.gui.catalog import catalog

    flat = next(a for a in catalog() if a.id == "quant2d")
    threshold = next(p for p in flat.params if p.name == "threshold")
    assert threshold.default == "li"
    assert "Otsu suits bright, separate objects such as nuclei" in threshold.help
