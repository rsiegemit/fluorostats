"""Folders the user chooses in the desktop app (the Open dialog, a drop) become readable:
an external drive outside the home folder, say. Everything else stays confined."""

from __future__ import annotations

import pytest

pytest.importorskip("fastapi")

from fastapi.testclient import TestClient  # noqa: E402

from fluorostats.gui import create_app  # noqa: E402
from fluorostats.gui.security import TOKEN_HEADER  # noqa: E402
from fluorostats.gui.settings import GuiSettings  # noqa: E402


def client_for(settings: GuiSettings) -> TestClient:
    client = TestClient(create_app(settings), base_url="http://localhost")
    client.headers[TOKEN_HEADER] = settings.token
    return client


@pytest.fixture
def layout(tmp_path):
    home = tmp_path / "home"
    drive = tmp_path / "Volumes" / "Lab drive"
    other = tmp_path / "Volumes" / "Other drive"
    for d in (home, drive / "Gels", other):
        d.mkdir(parents=True)
    (drive / "Gels" / "a.tif").write_bytes(b"x")
    (other / "b.tif").write_bytes(b"x")
    return home, drive, other, tmp_path / "work"


def test_a_folder_chosen_in_the_app_becomes_readable_and_is_remembered(layout):
    home, drive, other, work = layout
    c = client_for(GuiSettings.create([home], work, desktop=True))
    gels = drive / "Gels"
    assert c.get("/api/files", params={"path": str(gels)}).status_code == 403
    r = c.post("/api/roots/grant", json={"paths": [str(gels)]})
    assert r.status_code == 200 and str(gels) in r.json()["roots"]
    assert c.get("/api/files", params={"path": str(gels)}).status_code == 200
    # a file chosen (a stack) grants its folder
    r = c.post("/api/roots/grant", json={"paths": [str(other / "b.tif")]})
    assert str(other) in r.json()["roots"]
    assert c.get("/api/roots").json()["roots"][-2:] == [str(gels), str(other)]
    # what the user has not chosen stays confined, even beside a chosen folder
    assert c.get("/api/files", params={"path": str(drive)}).status_code == 403
    # a folder already readable is not added twice
    c.post("/api/roots/grant", json={"paths": [str(gels / "."), str(home)]})
    assert c.get("/api/roots").json()["roots"].count(str(gels)) == 1
    assert c.get("/api/roots").json()["roots"].count(str(home)) == 1
    # the next launch remembers the folders chosen, as long as they are there
    other_files = list(other.iterdir())
    for f in other_files:
        f.unlink()
    other.rmdir()
    again = client_for(GuiSettings.create([home], work, desktop=True))
    assert again.get("/api/roots").json()["roots"] == [str(home), str(gels)]
    # the chosen folders, told from the library roots: each one a dataset, not a library of them
    assert again.get("/api/roots").json()["granted"] == [str(gels)]
    assert again.get("/api/files", params={"path": str(gels)}).status_code == 200


def test_a_root_moved_away_while_the_app_runs_is_no_longer_offered(layout):
    """(r14 walk-2 L-i): the folder picker still offered a chosen folder after it had been moved."""
    home, drive, other, work = layout
    c = client_for(GuiSettings.create([home], work, desktop=True))
    c.post("/api/roots/grant", json={"paths": [str(other)]})
    assert str(other) in c.get("/api/roots").json()["roots"]
    other.rename(other.with_name("Other drive moved"))
    said = c.get("/api/roots").json()
    assert str(other) not in said["roots"] and str(other) not in said["granted"]
    assert said["roots"][0] == str(home)


def test_remembered_folders_that_cannot_be_read_back_are_ignored(layout):
    import json

    from fluorostats.gui import files
    from fluorostats.gui.prefs import PREFS_FILE

    home, drive, _, work = layout
    for saved in ("not json", json.dumps({"a": 1}), json.dumps([3, str(drive)])):
        settings = GuiSettings.create([home], work, desktop=True)
        (work / PREFS_FILE).write_text(json.dumps({files.GRANTED_KEY: saved}))
        files.load_granted(settings)
        assert settings.granted == ([drive] if str(drive) in saved else [])


def test_only_the_desktop_app_grants_and_never_a_whole_disk_or_a_missing_folder(layout, tmp_path):
    home, drive, _, work = layout
    browser = client_for(GuiSettings.create([home], work))
    assert browser.post("/api/roots/grant", json={"paths": [str(drive)]}).status_code == 403
    app = client_for(GuiSettings.create([home], work, desktop=True))
    assert app.post("/api/roots/grant", json={"paths": [tmp_path.anchor]}).status_code == 400
    assert app.post("/api/roots/grant", json={"paths": [str(drive / "nope")]}).status_code == 404
    assert app.post("/api/roots/grant", json={"paths": ["a\x00b"]}).status_code == 400
    assert app.get("/api/files", params={"path": str(drive)}).status_code == 403


def test_a_page_cannot_grant_itself_a_folder_through_the_remembered_state(layout, tmp_path):
    """(cycle server #1) A grant is the app's Open dialog or a drop, never a value a page
    writes: keys outside the interface's own are refused, and a whole disk saved by hand
    is not granted at the next launch."""
    import json

    from fluorostats.gui import files
    from fluorostats.gui.prefs import PREFS_FILE

    home, drive, _, work = layout
    c = client_for(GuiSettings.create([home], work, desktop=True))
    for key in (files.GRANTED_KEY, "other"):
        r = c.post("/api/prefs", json={key: json.dumps([tmp_path.anchor])})
        assert r.status_code == 422 and key in r.text
        assert c.post("/api/prefs", json={key: None}).status_code == 422
    assert not (work / PREFS_FILE).exists()
    # a prefs.json edited by hand still never grants a whole disk
    saved = json.dumps([tmp_path.anchor, str(drive)])
    (work / PREFS_FILE).write_text(json.dumps({files.GRANTED_KEY: saved}))
    again = client_for(GuiSettings.create([home], work, desktop=True))
    assert again.get("/api/roots").json()["granted"] == [str(drive)]
    assert again.get("/api/files", params={"path": tmp_path.anchor}).status_code == 403
    # the page never sees the engine's own keys
    assert files.GRANTED_KEY not in again.get("/api/prefs").json()
