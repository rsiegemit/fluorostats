"""Which folder is a stack's dataset: the nearest folder whose sub-folders are alike (its
conditions, or batches of the same conditions), never a parent of unlike datasets."""

from __future__ import annotations

import re
import unicodedata
from pathlib import Path

from fastapi.testclient import TestClient

from fluorostats.gui import GuiSettings
from fluorostats.gui.app import create_app
from fluorostats.gui import datasets
from fluorostats.gui.datasets import dataset_folder
from fluorostats.gui.security import TOKEN_HEADER

REPO = Path(__file__).resolve().parent.parent


def tree(root: Path, files: list[str]) -> Path:
    for f in files:
        p = root / f
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_bytes(b"0")
    return root


def library(tmp_path: Path) -> Path:
    """A folder of unlike datasets, as a lab keeps them."""
    lib = tmp_path / "lib"
    sidecar = [f"layouts/csv_sidecar/img{i:03}.ome.tif" for i in range(1, 13)]
    flat = [
        f"layouts/flat_in_filename/2024-03-0{d}_{c}_rep{d}.ome.tif"
        for d in (1, 2, 3)
        for c in ("WT", "KO")
    ]
    nested = [
        f"layouts/nested/replicate {r}/{c}/2024-0{m}-15/s{i}.tif"
        for r in (1, 2)
        for c in ("Vehicle", "Drug X")
        for m in (1, 2)
        for i in (1, 2)
    ]
    dup = [
        f"edge/names_duplicate/batch {b}/{c}/{s}.tif"
        for b in "AB"
        for c in ("Control", "Treated")
        for s in ("blank", "sample 1", "sample 2")
    ]
    deep = [f"edge/nested/{c}/blank.tif" for c in ("Control", "Treated")]
    deep += [
        f"edge/nested/{c}/day {d}/sample {i}.tif"
        for c in ("Control", "Treated")
        for d in (1, 7)
        for i in (1, 2)
    ]
    tables = ["layouts/tables_only/measurements.csv", "layouts/csv_sidecar/samples.csv"]
    other = [
        "edge/conditions_2/A/a1.tif",
        "edge/conditions_2/B/b1.tif",
        "edge/conditions_2/A/a2.tif",
    ]
    other += [
        "edge/conditions_1/Only condition/s1.tif",
        "edge/conditions_1/Only condition/blank.tif",
    ]
    # a collection of unlike experiments, each with conditions A and B: each its own dataset
    other += [f"geometry/{g}/{c}/s1.tif" for g in ("anisotropic", "thin", "deep") for c in "AB"]
    return tree(lib, sidecar + flat + nested + dup + deep + tables + other)


def test_the_nearest_folder_of_alike_conditions_never_a_parent_of_unlike_datasets(tmp_path):
    lib = library(tmp_path)
    roots = (lib,)
    cases = {
        "layouts/csv_sidecar/img001.ome.tif": "layouts/csv_sidecar",
        "layouts/flat_in_filename/2024-03-01_WT_rep1.ome.tif": "layouts/flat_in_filename",
        "layouts/nested/replicate 1/Drug X/2024-01-15/s1.tif": "layouts/nested",
        "edge/names_duplicate/batch A/Control/sample 1.tif": "edge/names_duplicate",
        "edge/nested/Control/day 1/sample 1.tif": "edge/nested",
        "edge/nested/Treated/blank.tif": "edge/nested",
        "edge/conditions_2/A/a1.tif": "edge/conditions_2",
        # one folder of stacks alone in its parent is the dataset, never its parent's one condition
        "edge/conditions_1/Only condition/s1.tif": "edge/conditions_1/Only condition",
        "geometry/thin/A/s1.tif": "geometry/thin",
    }
    for stack, dataset in cases.items():
        assert (stack, dataset_folder(lib / stack, roots)) == (stack, lib / dataset)


def test_a_lone_folder_of_stacks_in_a_project_folder_is_the_dataset_not_a_condition(tmp_path):
    """One stack-holding folder beside other folders (a project's runs) is a dataset kept there;
    two alike ones are the conditions of their parent."""
    root = tree(tmp_path / "proj", ["Only/a.oib", "Only/b.oib", "runs/run 1/per_file.csv"])
    assert dataset_folder(root / "Only" / "a.oib", (tmp_path,)) == root / "Only"
    # alone in its parent, or beside a folder of notes: still the dataset, never its parent's one condition
    alone = tree(tmp_path / "alone", ["Only/a.oib", "Only/b.oib"])
    assert dataset_folder(alone / "Only" / "a.oib", (tmp_path,)) == alone / "Only"
    notes = tree(tmp_path / "notes", ["Only/a.oib", "notes/read me.txt"])
    assert dataset_folder(notes / "Only" / "a.oib", (tmp_path,)) == notes / "Only"
    pair = tree(tmp_path / "pair", ["A/a.oib", "B/b.oib"])
    assert dataset_folder(pair / "A" / "a.oib", (tmp_path,)) == pair


def test_a_root_that_is_the_dataset_and_a_folder_opened_as_one(tmp_path):
    lib = library(tmp_path)
    # the browser launched on the dataset itself: its conditions' folder is the root
    names = lib / "edge" / "names_duplicate"
    assert dataset_folder(names / "batch A" / "Control" / "blank.tif", (names,)) == names
    # never above a root, even when the folder above looks alike
    batch = names / "batch A"
    assert dataset_folder(batch / "Control" / "blank.tif", (batch,)) == batch
    # a folder the user opened as a dataset (granted) is one, whatever is beside it
    control = batch / "Control"
    assert dataset_folder(control / "blank.tif", (lib,), granted=(control,)) == control
    # a home folder or a folder directly in it holds datasets, never is one
    home = tmp_path / "home"
    tree(home, ["Downloads/Set A/a.tif", "Downloads/Set B/b.tif"])
    assert (
        dataset_folder(home / "Downloads" / "Set A" / "a.tif", (home,), home=home)
        == home / "Downloads" / "Set A"
    )


def test_only_the_systems_own_places_in_the_home_folder_hold_datasets(tmp_path):
    home = tmp_path / "home"
    # a folder of conditions directly in the home folder: the dataset when named by its owner,
    # a place holding datasets when the system made it (in any language, case or normal form)
    kept = ["Gel study", "Proyecto", "Escaneos 2026", "Scans", "Dropbox sync"]
    places = ["Downloads", "DESKTOP", "Descargas", "Te\u0301le\u0301chargements", "OneDrive"]
    places += ["Google Drive", "A\u0301rea de Trabalho", "Imágenes", "Schreibtisch"]
    tree(home, [f"{n}/{c}/s.tif" for n in kept + places for c in ("Control", "Treated")])
    for name in kept:
        stack = home / name / "Control" / "s.tif"
        assert (name, dataset_folder(stack, (home,), home=home)) == (name, home / name)
    for name in places:
        stack = home / name / "Control" / "s.tif"
        assert (name, dataset_folder(stack, (home,), home=home)) == (name, stack.parent)
    # never up into the home folder itself, or above it
    stack = home / "Gel study" / "Control" / "s.tif"
    assert dataset_folder(stack, (tmp_path,), home=home) == home / "Gel study"
    # one level further down is no different: a dataset in Downloads is climbed into
    tree(home, ["Downloads/Set/Control/s.tif", "Downloads/Set/Treated/s.tif"])
    assert dataset_folder(home / "Downloads/Set/Control/s.tif", (home,), home=home) == (
        home / "Downloads" / "Set"
    )


def test_the_engine_answers_for_a_dataset_kept_in_the_home_folder_as_the_interface_does(
    tmp_path, monkeypatch
):
    home = tmp_path / "home"
    tree(
        home, [f"{n}/{c}/s.tif" for n in ("Gel study", "Downloads") for c in ("Control", "Treated")]
    )
    monkeypatch.setattr(Path, "home", lambda: home)
    settings = GuiSettings.create([home], tmp_path / "work", static_dir=tmp_path / "static")
    client = TestClient(create_app(settings), base_url="http://localhost")
    client.headers[TOKEN_HEADER] = settings.token
    for name, dataset in (("Gel study", "Gel study"), ("Downloads", "Downloads/Control")):
        stack = home / name / "Control" / "s.tif"
        answer = client.get("/api/dataset", params={"path": str(stack)}).json()
        assert (name, answer) == (name, {"path": str(home / dataset)})


def test_the_system_places_are_the_interfaces():
    # the interface's openDataset.ts and the engine name the places the system makes in a home folder alike
    source = REPO / "gui" / "src" / "features" / "experiment" / "openDataset.ts"
    block = re.search(
        r"const SYSTEM_PLACES = new Set\(\s*\[(.*?)\]\.map\(", source.read_text("utf-8"), re.S
    )
    assert block is not None
    names = [unicodedata.normalize("NFC", n) for n in re.findall(r'"([^"]+)"', block[1])]
    assert len(names) == len(set(names)) and set(names) == datasets.SYSTEM_PLACES


def test_a_dataset_with_a_stray_folder_and_two_flat_datasets_side_by_side(tmp_path):
    lib = tmp_path / "lib"
    # eight conditions and two folders of extra images, grouped deeper: still one dataset
    conds = [
        f"Gel/{g} {d}D/s{i}.oib"
        for g in ("Glass", "Hollow")
        for d in (1, 7, 14, 21)
        for i in (1, 2)
    ]
    extra = [f"Gel/_immuno/{g} top/s.oib" for g in ("Glass", "Hollow")] + [
        f"Gel/_middle/{g}/s.oib" for g in ("Glass", "Hollow")
    ]
    # two flat datasets beside each other, one with its sample sheet: each its own
    flat = [
        "Pair/sheet/img1.tif",
        "Pair/sheet/img2.tif",
        "Pair/sheet/samples.csv",
        "Pair/by name/WT_1.tif",
        "Pair/by name/KO_1.tif",
    ]
    tree(lib, conds + extra + flat)
    assert dataset_folder(lib / "Gel" / "Glass 7D" / "s1.oib", (lib,)) == lib / "Gel"
    assert dataset_folder(lib / "Pair" / "sheet" / "img1.tif", (lib,)) == lib / "Pair" / "sheet"


def test_what_never_makes_folders_alike(tmp_path, monkeypatch):
    lib = tmp_path / "lib"
    # one deeper folder alone; folders whose sub-folders differ; a folder of too many
    tree(lib, ["solo/Set/A/a.tif", "solo/Set/B/b.tif"])
    assert dataset_folder(lib / "solo" / "Set" / "A" / "a.tif", (lib,)) == lib / "solo" / "Set"
    tree(
        lib,
        [
            "mixed/rep 1/A/a.tif",
            "mixed/rep 1/B/b.tif",
            "mixed/rep 2/A/a.tif",
            "mixed/rep 2/C/c.tif",
        ],
    )
    assert (
        dataset_folder(lib / "mixed" / "rep 1" / "A" / "a.tif", (lib,)) == lib / "mixed" / "rep 1"
    )
    tree(lib, [f"many/{i}/A/a.tif" for i in range(3)] + [f"many/{i}/B/b.tif" for i in range(3)])
    monkeypatch.setattr(datasets, "MAX_FOLDERS", 2)
    assert dataset_folder(lib / "many" / "0" / "A" / "a.tif", (lib,)) == lib / "many" / "0"
    monkeypatch.undo()
    assert dataset_folder(lib / "many" / "0" / "A" / "a.tif", (lib,)) == lib / "many"
    # a system folder beside the conditions, and a folder that cannot be read, change nothing
    tree(lib, ["sys/A/a.tif", "sys/B/b.tif", "sys/__pycache__/x.tif"])
    (lib / "sys" / "locked").mkdir()
    (lib / "sys" / "locked").chmod(0)
    try:
        assert dataset_folder(lib / "sys" / "A" / "a.tif", (lib,)) == lib / "sys"
        assert (
            dataset_folder(lib / "sys" / "locked" / "A" / "a.tif", (lib,))
            == lib / "sys" / "locked" / "A"
        )
    finally:
        (lib / "sys" / "locked").chmod(0o755)


def test_the_engine_answers_for_a_readable_stack_only(tmp_path):
    lib = library(tmp_path)
    settings = GuiSettings.create([lib], tmp_path / "work", static_dir=tmp_path / "static")
    client = TestClient(create_app(settings), base_url="http://localhost")
    client.headers[TOKEN_HEADER] = settings.token
    stack = lib / "layouts" / "csv_sidecar" / "img001.ome.tif"
    assert client.get("/api/dataset", params={"path": str(stack)}).json() == {
        "path": str(lib / "layouts" / "csv_sidecar")
    }
    assert (
        client.get("/api/dataset", params={"path": str(tmp_path / "elsewhere.tif")}).status_code
        == 403
    )
