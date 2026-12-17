"""The run record (``run_config.json``) every command writes last in its output folder:
its settings, environment and inputs, its status; and the claim on an output folder that
keeps a run from mixing its files with another tool's or leaving an earlier run's beside
its own."""

from __future__ import annotations

import json
import os
import subprocess
from collections.abc import Iterable
from pathlib import Path

from . import backend, notes, stats
from .io import OPTIONAL_READERS, reading_record
from .manifest import READING_FIELDS, names_time_points

# The record every run writes in its output folder: settings, environment, inputs read.
RUN_RECORD = "run_config.json"
# A finished run's status: "complete", or "incomplete" when it left a stack out that
# it was asked to measure (one it could not measure, under ``failures``, or one an
# earlier run could not, ``skipped``). The marker of a run still going (or stopped)
# says "incomplete" too, but holds nothing but its tool; readers of older runs, which
# say "complete" with their ``failures``, read those as before.
STATUS_COMPLETE, STATUS_INCOMPLETE = "complete", "incomplete"


# the libraries whose versions a run records (beside fluorostats' own); the desktop
# build copies each one's metadata into the frozen engine (build-sidecar.sh)
RECORDED_PACKAGES = ("numpy", "scipy", "scikit-image", "tifffile", "pandas", "matplotlib", "skan")


def environment() -> dict:
    """Package versions + optional-reader availability, for the reproducibility record.

    ``packages["fluorostats"]`` is the version of the code that ran
    (``fluorostats.__version__``, not an installed distribution's), and
    ``fluorostats_commit`` its git commit when it runs from a checkout (see
    `_git_commit`), else the commit a frozen engine was built from (`_build_commit`),
    else None. (The resolved per-file ``voxel_size_um`` is
    recorded per row in ``per_file.csv``.)
    """
    import importlib.metadata as _im
    import importlib.util as _iu
    import platform

    from . import __version__

    here = Path(__file__).parent
    pkgs: dict[str, str | None] = {"fluorostats": __version__}
    for p in RECORDED_PACKAGES:
        try:
            pkgs[p] = _im.version(p)
        except _im.PackageNotFoundError:
            pkgs[p] = None
    readers = {r: _iu.find_spec(r) is not None for r in OPTIONAL_READERS}
    return {
        "python": platform.python_version(),
        "packages": pkgs,
        "fluorostats_commit": _git_commit(here) or _build_commit(here),
        "optional_readers": readers,
    }


# the file holding the commit a frozen engine was built from, which build-sidecar.sh
# writes beside the package: the engine has no checkout to ask git in
BUILD_COMMIT_FILE = "_build_commit.txt"


def _build_commit(package_dir: Path) -> str | None:
    """The commit recorded in ``package_dir``'s `BUILD_COMMIT_FILE`; None without one."""
    try:
        return (package_dir / BUILD_COMMIT_FILE).read_text(encoding="utf-8").strip() or None
    except OSError:
        return None


def _git_commit(package_dir: Path) -> str | None:
    """Short SHA of the git checkout ``package_dir`` is tracked in, with ``-dirty``
    when tracked files under it have changes; None when it is not tracked by git
    (an installed package) or git is unavailable."""

    def git(*args: str) -> str:
        return subprocess.run(
            ["git", *args], cwd=package_dir, capture_output=True, encoding="utf-8", check=True
        ).stdout.strip()

    try:
        git("ls-files", "--error-unmatch", "__init__.py")
        sha = git("rev-parse", "--short", "HEAD")
        changed = git("status", "--porcelain", "--untracked-files=no", "--", ".")
    except (OSError, subprocess.CalledProcessError):
        return None
    return f"{sha}-dirty" if changed else sha


MISSED_KEYS = ("failures", "skipped")


def run_status(nested: dict | None) -> str:
    """`STATUS_INCOMPLETE` when ``nested`` (a run record's structured values) names a
    stack the run did not measure (`MISSED_KEYS`), else `STATUS_COMPLETE`."""
    missed = any((nested or {}).get(k) for k in MISSED_KEYS)
    return STATUS_INCOMPLETE if missed else STATUS_COMPLETE


def _said_once(record: dict, files: Iterable[str]) -> dict:
    """``record`` without the files of ``files`` under ``left_out_auto`` (what the run left
    out by itself: an empty file): a file the experiment says it left out is said once, as
    the experiment says it (r29 app-real N1). A path is the file it resolves to."""
    auto = record.get("left_out_auto")
    gone = {Path(f).resolve() for f in files}
    kept = [e for e in auto or [] if Path(e["file"]).resolve() not in gone]
    rest = {k: v for k, v in record.items() if k != "left_out_auto"}
    return {**rest, "left_out_auto": kept} if kept else rest


def record_skipped(output_dir: Path, skipped: list[str]) -> bool:
    """Add ``skipped`` (stacks left out because an earlier run could not measure them)
    to the finished run's record in ``output_dir`` and mark it incomplete; whether a
    record was there to change (an unreadable one is left as it is)."""
    path = Path(output_dir) / RUN_RECORD
    record = _read_record(path) if path.is_file() else None
    if record is None or not skipped:
        return False
    record = {**_said_once(record, skipped), "status": STATUS_INCOMPLETE, "skipped": [*skipped]}
    path.write_text(json.dumps(record, indent=2), encoding="utf-8")
    return True


def record_windows_fitted(output_dir: Path, depth_um: float | None) -> bool:
    """Say in the finished run's record in ``output_dir`` that its AUC windows were
    fitted to its shallowest counted stack, ``depth_um`` deep (Experiment's windows when
    the user set none), under ``auc_windows_fitted_to_um``, so its Methods can say so;
    whether a record was there to change."""
    path = Path(output_dir) / RUN_RECORD
    record = _read_record(path) if path.is_file() else None
    if record is None or depth_um is None:
        return False
    record = {**record, "auc_windows_fitted_to_um": float(depth_um)}
    path.write_text(json.dumps(record, indent=2), encoding="utf-8")
    return True


def record_left_out_why(output_dir: Path, why: dict[str, str]) -> bool:
    """Say in the finished run's record in ``output_dir`` why each stack the user's
    experiment left out was left out (``{path: reason}``, e.g. "left out by you"), under
    ``left_out_why``; whether a record was there to change. A choice leaves the run
    complete: `record_skipped` says when it is not."""
    path = Path(output_dir) / RUN_RECORD
    record = _read_record(path) if path.is_file() else None
    if record is None or not why:
        return False
    record = {**_said_once(record, why), "left_out_why": dict(why)}
    path.write_text(json.dumps(record, indent=2), encoding="utf-8")
    return True


def write_run_config(
    output_dir: Path, params: dict, nested: dict | None = None, tool: str | None = None
) -> Path:
    """Write ``run_config.json``: the run's parameters plus `environment`, so an
    output folder says how it was produced.

    ``tool`` (the command that ran, e.g. ``"depth"``) is the first key, then its
    ``"status"`` (`run_status`: "complete", or "incomplete" with ``failures``,
    replacing `mark_output_dir`'s marker); the tool is how
    `claim_output_dir` knows which tool's outputs a folder holds. The notes on its
    data the run raised (`notes.recorded`) are written under ``notes``. From ``params``
    only paths (as strings) and plain scalars are kept, then how the files were read
    when not as they say (`io.reading_record`: a time-lapse's maximum over time, a pixel
    size given), a Mann–Whitney p method other than exact (`stats.method_record`) and the
    device it computed on (`backend.record`).
    ``nested`` adds structured
    values verbatim (e.g. a batch driver's resolved manifest); anything not
    JSON-native in it is written as its string form. A resolved manifest's ``sweep``
    (`manifest.sweep_problems`) is also written at the top level, and one whose stacks
    name their time point (`manifest.names_time_points`) is read as ``time_points`` "each". A
    resolved manifest's ``data_folder`` (the dataset folder the run was filled from) is also
    written at the top level.
    """
    config: dict = {} if tool is None else {"tool": tool, "status": run_status(nested)}
    for k, v in params.items():
        if isinstance(v, Path):
            config[k] = str(v)
        elif isinstance(v, (str, int, float, bool, type(None))):
            config[k] = v
    config.update(reading_record())  # how its files were read, when not as they say
    config.update(stats.method_record())  # how its p-values were computed, when not exact
    config.update(backend.record())  # the device it computed on
    if nested:
        config.update(json.loads(json.dumps(nested, default=str)))
        resolved = config.get("resolved")
        if isinstance(resolved, dict) and "sweep" in resolved:  # a repeat at another value
            config["sweep"] = resolved["sweep"]
        if names_time_points(resolved):  # each time point a sample of its own (R15-1)
            config["time_points"] = "each"
        if isinstance(resolved, dict) and resolved.get(
            "data_folder"
        ):  # the dataset folder it was filled from
            config["data_folder"] = resolved["data_folder"]
        wrote = (config.get("files_read") or {}).get("output_dir")
        if isinstance(resolved, dict) and wrote:  # the folder written, not the manifest's default
            resolved["output_dir"] = wrote
        if isinstance(resolved, dict):  # read as the run read, an option over the manifest's
            read = reading_record()
            for k in READING_FIELDS:
                resolved.pop(k, None)
            resolved.update({k: read[k] for k in READING_FIELDS if k in read})
    if noted := notes.recorded():  # what the run says of its data (`notes.DataNote`)
        config["notes"] = noted
    config["_environment"] = environment()

    config_path = output_dir / RUN_RECORD
    with open(config_path, "w", encoding="utf-8") as f:
        json.dump(config, f, indent=2)
    return config_path


def remove_outputs(paths: Iterable[Path]) -> list[Path]:
    """Delete those of ``paths`` that exist (an earlier run's outputs); return them sorted.

    A tool calls this at the start of a run with the names it writes, so no earlier
    result sits next to this run's. Only the given paths are touched: a symlink is
    removed itself, never followed.
    """
    removed = sorted(p for p in paths if os.path.lexists(p))
    for path in removed:
        path.unlink()
    return removed


def mark_output_dir(out_dir: Path, tool: str) -> None:
    """Create ``out_dir`` and write the ``run_config.json`` marker
    ``{"tool": tool, "status": "incomplete"}``.

    A run marks its folder before its first output, so a folder that an interrupted
    or failed run left is still recognised as ``tool``'s on rerun; `write_run_config`
    replaces the marker with the full record (``"status": "complete"``) at the end.
    """
    out_dir.mkdir(parents=True, exist_ok=True)
    marker = {"tool": tool, "status": "incomplete"}
    (out_dir / RUN_RECORD).write_text(json.dumps(marker, indent=2), encoding="utf-8")


def claim_output_dir(
    out_dir: Path, tool: str, owned: Iterable[Path], overwrite: bool = False
) -> list[Path]:
    """Make ``out_dir`` ready for a run of ``tool``; return the earlier outputs removed.

    ``owned`` are the paths the tool writes (``run_config.json`` among them). The
    folder's ``run_config.json`` must name ``tool``: a folder another tool, or a run
    that recorded no tool (one from before 0.9), wrote is refused, and so is one that
    holds any owned name but no record (files the user put there). Then
    `remove_outputs` deletes the owned files and, when the folder exists,
    `mark_output_dir` marks it as ``tool``'s. ``overwrite`` replaces the files
    anyway, with a warning naming those that were not this tool's. Files are named
    relative to ``out_dir``. ValueError otherwise, and for a folder at an owned name
    (``overwrite`` or not: a run deletes files only).
    """
    out_dir = Path(out_dir)
    owned = list(owned)
    folders = [p for p in owned if p.is_dir() and not p.is_symlink()]
    if folders:
        raise ValueError(
            f"output folder {out_dir}: {_names(folders, out_dir)} is a folder, where "
            f"fluorostats {tool} writes a file. Move or rename it, or choose another folder."
        )
    record = out_dir / RUN_RECORD
    present = [p for p in owned if os.path.lexists(p) and p != record]
    found = None
    if record.exists():
        recorded = _read_record(record)
        if recorded is None or recorded.get("tool") != tool:
            found = f"holds {_whose(recorded)}"
    elif present:
        found = f"holds {_names(present, out_dir)} but no run_config.json"
    if found is None:
        removed = remove_outputs(owned)
    else:
        removed = _foreign(out_dir, tool, owned, overwrite, found)
    if out_dir.is_dir():
        mark_output_dir(out_dir, tool)
    return removed


def read_record(folder: str | Path) -> dict:
    """The run record (`RUN_RECORD`) in ``folder``; ValueError saying why when it cannot be
    read or holds no JSON object."""
    try:
        data = json.loads((Path(folder) / RUN_RECORD).read_text(encoding="utf-8"))
    except (OSError, ValueError) as e:  # UnicodeDecodeError and JSONDecodeError are ValueErrors
        raise ValueError(f"{RUN_RECORD} cannot be read: {e}") from e
    if not isinstance(data, dict):
        raise ValueError(f"{RUN_RECORD} does not hold a run record")
    return data


def _read_record(record: Path) -> dict | None:
    """The record in the file ``record``; None when it is unreadable or not a JSON object
    (the caller then treats the folder as not this tool's)."""
    try:
        return read_record(record.parent)
    except ValueError:
        return None


def _whose(record: dict | None) -> str:
    """Who wrote a folder whose run_config.json holds ``record`` (None: unreadable)."""
    if record is not None and "tool" not in record:
        return (
            "a run from an earlier fluorostats version (its run_config.json names no "
            "tool; pass --overwrite once to rerun there)"
        )
    recorded = None if record is None else record["tool"]
    if isinstance(recorded, str):
        return f"written by fluorostats {recorded} (run_config.json)"
    return "an unrecorded run (run_config.json)"


def _foreign(out_dir: Path, tool: str, owned: list[Path], overwrite: bool, found: str):
    """Refuse a folder whose files this tool did not write, or (``overwrite``) say
    which are replaced and remove them."""
    if not overwrite:
        raise ValueError(
            f"output folder {out_dir} {found}; fluorostats {tool} would replace files it "
            "did not write. Choose another folder, or pass --overwrite (overwrite=True)."
        )
    names = _names([p for p in owned if os.path.lexists(p)], out_dir)
    notes.warn(
        f"{out_dir}: replacing {names}, not written by an earlier fluorostats {tool} run.",
        RuntimeWarning,
        stacklevel=3,
    )
    return remove_outputs(owned)


def _names(paths: list[Path], out_dir: Path) -> str:
    """``paths`` relative to ``out_dir``, sorted and comma-separated, for a message."""
    return ", ".join(sorted(p.relative_to(out_dir).as_posix() for p in paths))


def stale_notices(removed: list[Path]) -> list[str]:
    """One line per removed earlier output that this run did not write again."""
    return [f"Removed stale {p} (not produced by this run)" for p in removed if not p.exists()]
