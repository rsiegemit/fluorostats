"""The desktop app's engine (gui.desktop) and the interface's remembered state (gui.prefs)."""

from __future__ import annotations

import asyncio
import contextlib
import dataclasses
import json
import logging
import os
import re
import signal
import subprocess
import sys
import threading
import time
from pathlib import Path

import pytest

pytest.importorskip("fastapi")

import httpx  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from fluorostats import __version__  # noqa: E402
from fluorostats.gui import create_app, desktop, prefs  # noqa: E402
from fluorostats.gui.app import DESKTOP_CSP  # noqa: E402
from fluorostats.gui.jobs import Job  # noqa: E402
from fluorostats.gui.security import TOKEN_HEADER  # noqa: E402
from fluorostats.gui.settings import GuiSettings  # noqa: E402

REPO = Path(__file__).resolve().parent.parent


def client_for(settings: GuiSettings) -> TestClient:
    client = TestClient(create_app(settings), base_url="http://localhost")
    client.headers[TOKEN_HEADER] = settings.token
    return client


@pytest.fixture
def settings(tmp_path):
    static = tmp_path / "static"
    static.mkdir()
    (static / "index.html").write_text("<!doctype html><title>t</title>")
    return GuiSettings.create([tmp_path], tmp_path / "work", static_dir=static)


def test_a_refused_folder_tells_the_desktop_app_its_menu_and_a_browser_the_command(
    tmp_path, settings
):
    """Outside the readable folders: the desktop app's refusal names File ▸ Open Folder…
    alone, never a command-line flag; the browser's still says how to start with it."""
    outside = tmp_path.parent / "elsewhere.tif"
    url = f"/api/stack/meta?path={outside}"
    desk = client_for(dataclasses.replace(settings, desktop=True)).get(url)
    assert desk.status_code == 403
    said = desk.json()["detail"]
    assert "Open Folder" in said and "--root" not in said and "fluorostats gui" not in said
    browser = client_for(settings).get(url).json()["detail"]
    assert "--root" in browser and "Open Folder" not in browser
    assert said.endswith("File › Open Folder…")  # its own mark ends it: no stop after the ellipsis
    assert browser.endswith("with --root and that folder.") and ".." not in browser


def test_app_data_dir_per_platform(tmp_path):
    home = tmp_path
    mac = desktop.app_data_dir("darwin", {}, home)
    assert mac == home / "Library" / "Application Support" / "FluoroStats"
    assert desktop.app_data_dir("win32", {"APPDATA": "C:/AppData"}, home) == Path(
        "C:/AppData/FluoroStats"
    )
    assert desktop.app_data_dir("win32", {}, home) == home / "AppData" / "Roaming" / "FluoroStats"
    linux = desktop.app_data_dir("linux", {}, home)
    assert linux == home / ".local" / "share" / "FluoroStats"
    assert desktop.app_data_dir("linux", {"XDG_DATA_HOME": "/x"}) == Path("/x/FluoroStats")
    assert desktop.app_data_dir().name == "FluoroStats"


def test_ready_line_is_one_json_object():
    line = desktop.ready_line(5123, "tok")
    assert "\n" not in line and json.loads(line) == {"port": 5123, "token": "tok"}


def test_python_c_reads_what_a_launcher_passes():
    assert desktop.python_c(["-c", "print(1)", "a", "b"]) == ["print(1)", "a", "b"]
    assert desktop.python_c(["-B", "-s", "-Wignore", "-c", "x"]) == ["x"]
    assert desktop.python_c([]) is None
    assert desktop.python_c(["-c"]) is None
    assert desktop.python_c(["--port", "1"]) is None


def test_run_stands_in_for_python_c(monkeypatch, capsys):
    monkeypatch.setattr(sys, "argv", ["fluorostats-server"])
    code = "import sys; print('ran', __name__, sys.argv)"
    assert desktop.run(["-c", code, "x"]) == 0
    assert capsys.readouterr().out.strip() == "ran __main__ ['-c', 'x']"


def test_run_serves_the_app_from_app_data(monkeypatch, tmp_path):
    seen = {}
    monkeypatch.setattr(desktop, "app_data_dir", lambda: tmp_path / "data")
    monkeypatch.setattr(desktop, "serve_desktop", lambda s, out, stdin: seen.update(s=s))
    monkeypatch.setattr(desktop, "leave", lambda code: seen.update(left=code))
    assert desktop.run([]) == 0
    s = seen["s"]
    assert s.desktop and s.workdir == tmp_path / "data" and s.roots == (Path.home().resolve(),)
    assert seen["left"] == 0  # the process ends once the server has stopped


class FakeJobs:
    def __init__(self, statuses):
        self.jobs = [
            Job(id=str(i), kind="domains", label="", created=0.0, output_dir="o", status=st)
            for i, st in enumerate(statuses)
        ]
        self.cancelled: list[str] = []

    def list(self):
        return self.jobs

    def cancel(self, job_id, closing=False):
        assert closing  # the app closing, not the user stopping it
        self.cancelled.append(job_id)


def test_stop_jobs_cancels_only_unfinished():
    jobs = FakeJobs(["queued", "running", "succeeded", "failed"])
    desktop.stop_jobs(jobs)  # type: ignore[arg-type]
    assert jobs.cancelled == ["0", "1"]


def test_a_run_the_app_closed_on_says_so_after_a_restart(tmp_path):
    # quitting the engine mid-run said "You stopped this run" once it started again
    from fluorostats.gui.jobs import JobManager

    slow = tmp_path / "slow"
    slow.write_text("#!/bin/sh\necho '  [A] s1.tif'\nexec sleep 30\n")
    slow.chmod(0o755)
    jm = JobManager(tmp_path / "w", max_jobs=1, python=str(slow))
    running = jm.submit("quant3d", {"input_dir": str(tmp_path)}, None, "a")
    queued = jm.submit("quant3d", {"input_dir": str(tmp_path)}, None, "b")
    deadline = time.time() + 10
    while "s1.tif" not in jm.log(running.id)[0] and time.time() < deadline:  # mid-run
        time.sleep(0.05)
    desktop.stop_jobs(jm)  # the app quits
    ended = jm.wait(running.id, timeout=20)
    assert ended.status == "interrupted" and ended.returncode != 0
    assert jm.get(queued.id).status == "interrupted"
    again = JobManager(tmp_path / "w", python=sys.executable)  # the engine starts again
    assert again.get(running.id).status == "interrupted"


def test_a_run_waiting_for_one_the_app_closed_on_is_interrupted_with_it(tmp_path):
    # a sweep repeat's scoring waits for the repeat: closing the app marked it "cancelled"
    from fluorostats.gui.jobs import JobManager

    slow = tmp_path / "slow"
    slow.write_text("#!/bin/sh\nexec sleep 30\n")
    slow.chmod(0o755)
    jm = JobManager(tmp_path / "w", max_jobs=1, python=str(slow))
    running = jm.submit("quant3d", {"input_dir": str(tmp_path)}, None, "a")
    waiting = jm.submit("quant3d", {"input_dir": str(tmp_path)}, None, "b", after=running.id)
    jm.cancel(running.id, closing=True)  # the app closing reaches the running one first
    jm.wait(running.id, timeout=20)
    assert jm.get(waiting.id).status == "interrupted" and jm.get(waiting.id).error is None


@pytest.mark.parametrize("lines", [["hello\n", "stop\n", "after\n"], ["hello\n"]])
def test_watch_stdin_stops_on_stop_or_end(lines):
    stopped = threading.Event()
    desktop.watch_stdin(iter(lines), stopped.set).join(5)
    assert stopped.is_set()


def test_listening_socket_queues_its_named_backlog(monkeypatch):
    import socket

    seen = []
    real = socket.socket.listen
    monkeypatch.setattr(socket.socket, "listen", lambda s, n: seen.append(n) or real(s, n))
    desktop.listening_socket().close()
    assert seen == [desktop.BACKLOG]


def test_listening_socket_is_local_and_accepts():
    sock = desktop.listening_socket()
    try:
        host, port = sock.getsockname()
        assert host == "127.0.0.1" and port > 0
    finally:
        sock.close()


class Lines:
    """stdin that says "stop" once released."""

    def __init__(self):
        self.release = threading.Event()

    def __iter__(self):
        self.release.wait(30)
        yield "stop\n"


class Out:
    def __init__(self):
        self.text = ""

    def write(self, s):
        self.text += s

    def flush(self):
        pass


def test_serve_desktop_announces_serves_and_stops(settings):
    out, stdin = Out(), Lines()
    s = GuiSettings(**{**settings.__dict__, "desktop": True})
    thread = threading.Thread(target=desktop.serve_desktop, args=(s, out, stdin))
    thread.start()
    try:
        end = time.time() + 20
        while "\n" not in out.text and time.time() < end:
            time.sleep(0.02)
        ready = json.loads(out.text)
        assert ready["token"] == s.token
        url = f"http://127.0.0.1:{ready['port']}"
        r = httpx.get(f"{url}/api/health", headers={TOKEN_HEADER: s.token}, timeout=10)
        assert r.json()["status"] == "ok"
        page = httpx.get(f"{url}/", timeout=10)
        assert page.headers["content-security-policy"] == DESKTOP_CSP
    finally:
        stdin.release.set()
        thread.join(20)
    assert not thread.is_alive()


def test_desktop_csp_allows_only_the_engine(settings):
    browser = client_for(settings).get("/")
    assert "content-security-policy" not in browser.headers
    app = client_for(GuiSettings(**{**settings.__dict__, "desktop": True}))
    csp = app.get("/").headers["content-security-policy"]
    assert "default-src 'self'" in csp and "connect-src 'self' ipc: http://ipc.localhost" in csp
    assert not re.search(r"https?://(?!ipc\.localhost)", csp)


def test_prefs_round_trip_and_survive_a_restart(settings):
    c = client_for(settings)
    assert c.get("/api/prefs").json() == {}
    a, b, n = "fluorostats.a", "fluorostats.b", "fluorostats.n"
    assert c.post("/api/prefs", json={a: "1", b: "2"}).json() == {a: "1", b: "2"}
    assert c.post("/api/prefs", json={a: None, n: "3"}).json() == {b: "2", n: "3"}
    assert client_for(settings).get("/api/prefs").json() == {b: "2", n: "3"}
    assert not (settings.workdir / "prefs.tmp").exists()
    assert c.post("/api/prefs", json={n: 1}).status_code == 422


def test_prefs_refuse_too_much(settings, monkeypatch):
    monkeypatch.setattr(prefs, "MAX_BYTES", 10)
    c = client_for(settings)
    assert c.post("/api/prefs", json={"fluorostats.a": "x" * 20}).status_code == 413
    assert c.get("/api/prefs").json() == {}


def test_read_prefs_ignores_bad_files(tmp_path):
    f = tmp_path / "prefs.json"
    assert prefs.read_prefs(f) == {}
    f.write_text("{not json")
    assert prefs.read_prefs(f) == {}
    f.write_text("[1, 2]")
    assert prefs.read_prefs(f) == {}
    f.write_text('{"a": "1", "b": 2}')
    assert prefs.read_prefs(f) == {"a": "1"}


def test_prefs_need_the_token(settings):
    anon = TestClient(create_app(settings), base_url="http://localhost")
    assert anon.get("/api/prefs").status_code == 401
    assert anon.post("/api/prefs", json={}).status_code == 401


def test_desktop_app_versions_follow_the_package():
    conf = json.loads((REPO / "desktop" / "src-tauri" / "tauri.conf.json").read_text())
    cargo = (REPO / "desktop" / "src-tauri" / "Cargo.toml").read_text()
    package = json.loads((REPO / "desktop" / "package.json").read_text())
    pyproject = (REPO / "pyproject.toml").read_text()
    assert package["version"] == __version__
    assert f'\nversion = "{__version__}"\n' in cargo
    assert f'\nversion = "{__version__}"\n' in pyproject
    # Tauri reads the app's version (the About box's) from package.json itself
    assert conf["version"] == "../package.json"


def test_the_into_data_question_has_one_title_in_the_app_and_the_desktop_save():
    # the run's question (gui DataFolderAsk) and the desktop Save sheet's ask the same thing in the same words
    ask = (REPO / "gui" / "src" / "features" / "commands" / "DataFolderAsk.tsx").read_text()
    save = (REPO / "desktop" / "src-tauri" / "src" / "save.rs").read_text()
    title = re.search(r'DATA_ASK_TITLE = "([^"]+)"', ask)
    assert title and f'.title("{title.group(1)}")' in save


def test_snapshot_hook_is_never_in_a_release_build():
    shell = REPO / "desktop" / "src-tauri"
    snapshot = (shell / "src" / "snapshot.rs").read_text()
    main = (shell / "src" / "main.rs").read_text()
    cargo = (shell / "Cargo.toml").read_text()
    # a release build with the feature does not compile
    assert "#[cfg(not(debug_assertions))]\ncompile_error!(" in snapshot
    # the module and its start are behind the feature, which no build turns on by default
    gate = '#[cfg(all(feature = "snapshot", target_os = "macos"))]'
    assert f"{gate}\nmod snapshot;" in main
    assert main.count(gate) == 2 and main.count("snapshot::") == 1
    assert "\ndefault =" not in cargo


def test_self_update_is_never_in_a_release_build():
    shell = REPO / "desktop" / "src-tauri"
    module = (shell / "src" / "self_update.rs").read_text()
    main = (shell / "src" / "main.rs").read_text()
    assert "#[cfg(not(debug_assertions))]\ncompile_error!(" in module
    gate = "#[cfg(debug_assertions)]"
    assert f"{gate}\nmod self_update;" in main
    assert f"{gate}\n            self_update::run_if_asked(" in main
    assert main.count("self_update::") == 1
    assert 'env!("SELF_UPDATE_ENV")' in module
    # the release config points at the public releases only, over TLS
    updater = json.loads((shell / "tauri.conf.json").read_text())["plugins"]["updater"]
    assert updater["endpoints"] == [
        "https://github.com/rsiegemit/fluorostats/releases/latest/download/latest.json"
    ]
    assert "dangerousInsecureTransportProtocol" not in updater


def test_the_windows_installer_ends_the_engine_it_names():
    hooks = (REPO / "desktop" / "src-tauri" / "windows" / "hooks.nsh").read_text()
    name = _shell_env()["ENGINE_NAME"]
    assert hooks.count(f"taskkill /F /T /IM {name}.exe") == 2


def test_app_data_dir_honours_its_override(tmp_path):
    env = {desktop.DATA_DIR_ENV: str(tmp_path / "dev")}
    assert desktop.app_data_dir("darwin", env, tmp_path) == tmp_path / "dev"
    unset = desktop.app_data_dir("darwin", {desktop.DATA_DIR_ENV: ""}, tmp_path)
    assert unset.name == "FluoroStats"


def test_a_terminating_signal_cancels_the_analyses_and_stops_the_engine(settings):
    app = create_app(settings)
    jobs = FakeJobs(["running", "succeeded"])
    app.state.jobs = jobs
    server = desktop.engine_server(app)
    assert server.config.timeout_graceful_shutdown == desktop.SHUTDOWN_GRACE
    server.handle_exit(signal.SIGTERM, None)
    assert jobs.cancelled == ["0"] and server.should_exit


def test_a_request_the_stop_cancels_is_not_logged_but_any_other_error_is(settings):
    """r38 app-real Q1: only the cancellation of a request while the server is stopping is expected."""
    desktop.engine_server(create_app(settings))
    server = desktop.engine_server(create_app(settings))
    errors = logging.getLogger("uvicorn.error")
    assert sum(isinstance(f, desktop._CancelledByShutdown) for f in errors.filters) == 1
    seen: list[str] = []
    handler = logging.Handler()
    handler.emit = lambda record: seen.append(record.getMessage())  # type: ignore[method-assign]
    errors.addHandler(handler)
    try:
        errors.error("serving", exc_info=asyncio.CancelledError())
        server.should_exit = True
        errors.error("stopping", exc_info=asyncio.CancelledError())
        errors.error("failed", exc_info=ValueError("x"))
        errors.error("no exception")
    finally:
        errors.removeHandler(handler)
    assert seen == ["serving", "failed", "no exception"]


def test_leave_flushes_and_ends_the_process_whatever_threads_wait(monkeypatch):
    ended = []
    monkeypatch.setattr(desktop.os, "_exit", ended.append)
    desktop.leave(3)
    assert ended == [3]


def test_a_stop_ends_the_engine_at_once_though_a_request_thread_is_blocked(tmp_path):
    """r37 desktop-window N1: a request blocked in a worker thread (a folder listing macOS had
    not yet allowed) kept the process alive for as long as it waited, past the app's quit.
    r38 app-real Q1: and the quit that cancels that request writes nothing to stderr (it wrote
    the ASGI traceback of the cancellation, which is expected, not a fault)."""
    marker = tmp_path / "blocked"
    script = (
        "import sys, time\n"
        "from pathlib import Path\n"
        "from fluorostats.gui import desktop\n"
        "real = desktop.create_app\n"
        "def block():\n"
        f"    Path({str(marker)!r}).write_text('x')\n"
        "    time.sleep(120)\n"
        "def blocking_app(settings):\n"
        "    app = real(settings)\n"
        "    app.add_api_route('/api/block', block)\n"
        "    app.router.routes.insert(0, app.router.routes.pop())\n"
        "    return app\n"
        "desktop.create_app = blocking_app\n"
        "sys.exit(desktop.run([]))\n"
    )
    env = {**os.environ, desktop.DATA_DIR_ENV: str(tmp_path / "data")}
    proc = subprocess.Popen(
        [sys.executable, "-c", script],
        stdin=subprocess.PIPE,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
        env=env,
    )

    def ask(url: str, token: str) -> None:
        with contextlib.suppress(httpx.HTTPError):  # the engine ends with the request unanswered
            httpx.get(url, headers={TOKEN_HEADER: token}, timeout=60)

    try:
        ready = json.loads(proc.stdout.readline())
        url = f"http://127.0.0.1:{ready['port']}/api/block"
        threading.Thread(target=ask, args=(url, ready["token"]), daemon=True).start()
        end = time.time() + 30
        while not marker.exists() and time.time() < end:
            time.sleep(0.02)
        assert marker.exists()
        proc.stdin.write("stop\n")
        proc.stdin.flush()
        started = time.time()
        assert proc.wait(timeout=30) == 0
        assert time.time() - started < 10
        assert "Traceback" not in proc.stderr.read()
    finally:
        proc.kill()
        proc.wait()


def test_serve_desktop_stops_on_a_hangup(settings, monkeypatch):
    """Served from the main thread, SIGHUP stops the engine as SIGTERM does."""
    import uvicorn

    installed = {}
    served = {}
    monkeypatch.setattr(desktop.signal, "signal", lambda sig, h: installed.update({sig: h}))
    monkeypatch.setattr(desktop, "watch_stdin", lambda stdin, stop: None)

    def run(self, sockets):
        installed[signal.SIGHUP](signal.SIGHUP, None)
        served["exit"] = self.should_exit
        sockets[0].close()

    monkeypatch.setattr(uvicorn.Server, "run", run)
    desktop.serve_desktop(GuiSettings(**{**settings.__dict__, "desktop": True}), Out(), [])
    assert served == {"exit": True}


def test_desktop_associations_follow_the_readable_formats():
    """Finder's Open With and the Dock offer every format FluoroStats reads, and folders."""
    from fluorostats import io as fio

    conf = json.loads((REPO / "desktop" / "src-tauri" / "tauri.conf.json").read_text())
    assoc = conf["bundle"]["fileAssociations"]
    # each extension under its own format's name, not merely the same sets of both
    pairs = {(e, a["name"]) for a in assoc for e in a["ext"]}
    assert pairs == {(ext.lstrip("."), f.description) for ext, f in fio.FORMATS.items()}
    assert any(a.get("contentTypes") == ["public.folder"] for a in assoc)
    # never the default app for a type: other apps keep opening .tif and .png
    assert {a["rank"] for a in assoc} == {"Alternate"}


def test_shell_commands_are_one_set_wherever_named():
    """shell.env's CMD_ names are the Rust commands registered, the interface's IPC and the splash's call."""
    shell = REPO / "desktop"
    env = dict(
        line.split("=", 1)
        for line in (shell / "shell.env").read_text().splitlines()
        if line.strip() and not line.startswith("#")
    )
    commands = {v for k, v in env.items() if k.startswith("CMD_")}
    rust = "".join(p.read_text() for p in (shell / "src-tauri" / "src").glob("*.rs"))
    defined = set(re.findall(r"#\[tauri::command\]\s*pub (?:async )?fn (\w+)", rust))
    handler = re.search(r"generate_handler!\[([^\]]*)\]", rust)
    assert handler is not None
    registered = {n.strip().split("::")[-1] for n in handler.group(1).split(",") if n.strip()}
    tauri_ts = (REPO / "gui" / "src" / "lib" / "host" / "tauri.ts").read_text()
    ipc = re.search(r"const IPC = \{([^}]*)\}", tauri_ts)
    assert ipc is not None
    called = set(re.findall(r'"(\w+)"', ipc.group(1)))
    assert commands == defined == registered == called
    # the splash calls restart by its shell.env name, and build.rs allows every CMD_ name
    assert "invoke(SPLASH.restart)" in (shell / "splash" / "splash.js").read_text()
    build = (shell / "src-tauri" / "build.rs").read_text()
    assert 'starts_with("CMD_")' in build and 'name("CMD_RESTART")' in build


def _shell_env() -> dict[str, str]:
    text = (REPO / "desktop" / "shell.env").read_text()
    return dict(line.split("=", 1) for line in text.splitlines() if line.strip() and line[0] != "#")


def test_the_engine_contract_is_shell_env_wherever_named():
    """The stop line, the cache and data-folder variables, the splash's ?why= and the app's
    name are defined in shell.env: Rust reads each with env!, the splash through shell.js,
    and the Python copies (which cannot read it once installed) equal it."""
    env = _shell_env()
    assert desktop.STOP_LINE == env["STOP_LINE"]
    assert desktop.DATA_DIR_ENV == env["DATA_DIR_ENV"]
    assert desktop.APP_NAME == env["APP_NAME"]
    gui = REPO / "gui"
    assert (
        f'export const APP_NAME = "{env["APP_NAME"]}";' in (gui / "src/lib/appName.ts").read_text()
    )
    assert f"<title>{env['APP_NAME']}</title>" in (gui / "index.html").read_text()
    tauri = REPO / "desktop" / "src-tauri"
    conf = json.loads((tauri / "tauri.conf.json").read_text())
    assert conf["productName"] == env["APP_NAME"]
    # the executable too, which macOS names in its privacy prompts ("FluoroStats would like
    # to access files in your Downloads folder"), not the crate's lower-case binary
    assert conf["mainBinaryName"] == env["APP_NAME"]
    sidecar = (REPO / "desktop" / "sidecar" / "fluorostats_server.py").read_text()
    assert desktop.CACHE_ENV == env["CACHE_ENV"]
    assert "from fluorostats.gui_defaults import CACHE_ENV" in sidecar
    assert "os.environ.get(CACHE_ENV)" in sidecar
    rust = "".join(p.read_text() for p in (tauri / "src").glob("*.rs"))
    for key in ("STOP_LINE", "CACHE_ENV", "DATA_DIR_ENV", "SPLASH_WHY", "APP_NAME"):
        assert f'env!("{key}")' in rust, key
    # and no second copy of a value in a Rust string (comments may name the app)
    strings = re.findall(r'"(?:[^"\\\n]|\\.)*"', re.sub(r"//[^\n]*", "", rust))
    for key in ("CACHE_ENV", "DATA_DIR_ENV", "APP_NAME"):
        assert not [s for s in strings if env[key] in s], key
    # the stop line and the query name are common words: only a string of their own is a copy
    for key in ("STOP_LINE", "SPLASH_WHY"):
        assert not [s for s in strings if s.strip('"') in (env[key], env[key] + "\\n")], key
    assert 'name("SPLASH_WHY")' in (tauri / "build.rs").read_text()
    assert ".get(SPLASH.why)" in (REPO / "desktop" / "splash" / "splash.js").read_text()


def test_debug_builds_have_their_own_identity():
    shell = REPO / "desktop"
    conf = json.loads((shell / "src-tauri" / "tauri.conf.json").read_text())
    dev = json.loads((shell / "src-tauri" / "tauri.dev.conf.json").read_text())
    assert dev["identifier"] != conf["identifier"]
    assert dev["identifier"].startswith(conf["identifier"])
    scripts = json.loads((shell / "package.json").read_text())["scripts"]
    assert "tauri.dev.conf.json" in scripts["dev"] and "--debug" in scripts["build:debug"]
    engine = (shell / "src-tauri" / "src" / "engine.rs").read_text()
    assert 'env!("DATA_DIR_ENV")' in engine and "cfg!(debug_assertions)" in engine


def test_zoom_steps_are_shell_env_wherever_named():
    """The zoom steps the interface sends are the ones zoom.rs reads, both from shell.env."""
    env = _shell_env()
    steps = {env["ZOOM_IN"], env["ZOOM_OUT"], env["ZOOM_RESET"]}
    menu = (REPO / "gui" / "src" / "lib" / "host" / "menuKeys.ts").read_text()
    assert set(re.findall(r'step: "(\w+)"', menu)) == steps
    assert (
        set(re.search(r"type ZoomStep = ([^;]*);", menu).group(1).replace('"', "").split(" | "))
        == steps
    )
    zoom = (REPO / "desktop" / "src-tauri" / "src" / "zoom.rs").read_text()
    for key in ("ZOOM_IN", "ZOOM_OUT", "ZOOM_RESET"):
        assert f'env!("{key}")' in zoom, key
    strings = re.findall(r'"(?:[^"\\\n]|\\.)*"', re.sub(r"//[^\n]*", "", zoom))
    assert not [s for s in strings if s.strip('"') in steps]


def test_engine_workers_keep_the_lasting_font_cache():
    # The freezer's start-up hook points matplotlib at a new temporary folder in every
    # process, worker processes too, and freeze_support runs a worker and exits: the
    # lasting cache must be named before it, or 7 workers each re-index the fonts.
    sidecar = (REPO / "desktop" / "sidecar" / "fluorostats_server.py").read_text()
    assert sidecar.index('"MPLCONFIGDIR"') < sidecar.index("freeze_support()")
    smoke = (REPO / "desktop" / "scripts" / "smoke-engine.py").read_text()
    assert "def worker_cache" in smoke and "worker_cache(" in smoke.split("def check")[1]
    build = (REPO / "desktop" / "scripts" / "build-sidecar.sh").read_text()
    assert 'env "$CACHE_ENV=$smoke/cache"' in build
