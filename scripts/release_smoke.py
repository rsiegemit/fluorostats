"""Real-data release smoke: every configured real dataset's standard analysis, end to end.

    python3.13 scripts/release_smoke.py                  # every run in the config
    python3.13 scripts/release_smoke.py --only NAME ...  # some of them
    FLUOROSTATS_REALDATA_CONFIG=path python3.13 scripts/release_smoke.py

Each run is a job spec as the app submits it (``{"name", "kind", "spec", "expect", ...}``);
its command line is built by the app's own `fluorostats.gui.jobs.cli_args` and run through
the CLI in a fresh temporary folder, as the app runs a job. A run passes when it exits 0,
its run record says ``status: complete`` (when the config asks), and every frozen number
matches. Every folder a run reads (its ``watch`` list, plus the folder of each input path
in its spec) is listed before and after (names, sizes, mtimes): any entry that appears,
vanishes or changes fails the smoke, so an analysis can never write into the data.

The config holds real dataset paths, so it lives OUTSIDE the repository: by default
``~/.config/fluorostats/realdata.json``. Without it the smoke says so and exits 2.

Config schema::

    {"runs": [{
        "name": "a-run",                       # unique; shown in the report
        "kind": "depth",                       # a job kind (viability, quant3d, stats ...)
        "spec": {...},                         # the job spec; "{out:other-run}" in any
                                               # string is that run's output folder
        "after": "other-run",                  # optional: runs once that one passed
        "status": "complete",                  # optional: run_config.json "status"
        "watch": ["/data/folder"],             # folders that must not change
        "expect": [{"file": "contrasts.csv",   # a CSV in the output folder
                    "where": {"metric": "x", "test": "Spearman*"},  # * = prefix
                    "column": "p", "value": 0.0011655, "rtol": 1e-6,
                    "agg": "one" | "mean" | "count"}]}]}
"""

from __future__ import annotations

import argparse
import concurrent.futures as cf
import csv
import json
import math
import os
import shutil
import subprocess
import sys
import tempfile
import time
from collections.abc import Iterable
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

DEFAULT_CONFIG = Path.home() / ".config" / "fluorostats" / "realdata.json"
CONFIG_ENV = "FLUOROSTATS_REALDATA_CONFIG"
RUN_TIMEOUT_S = 3600
LIBRARIES = ("numpy", "scipy", "pandas", "scikit-image", "matplotlib", "tifffile", "oiffile")
CLI = "from fluorostats.cli import cli; cli(prog_name='fluorostats')"

Snapshot = dict[str, tuple[bool, int, int]]


@dataclass
class Outcome:
    name: str
    ok: bool = False
    seconds: float = 0.0
    problems: list[str] = field(default_factory=list)
    output: Path | None = None


def config_path(arg: str | None) -> Path:
    return Path(arg or os.environ.get(CONFIG_ENV) or DEFAULT_CONFIG).expanduser()


def snapshot(folder: Path) -> Snapshot:
    """Every entry under ``folder`` (and the folder itself): kind, size and mtime."""
    out: Snapshot = {}
    st = folder.stat()
    out["."] = (True, 0, st.st_mtime_ns)
    for root, dirs, files in os.walk(folder):
        for name in dirs + files:
            p = Path(root) / name
            try:
                s = p.lstat()
            except FileNotFoundError:  # vanished while listing: the comparison reports it
                continue
            is_dir = p.is_dir() and not p.is_symlink()
            out[str(p.relative_to(folder))] = (is_dir, 0 if is_dir else s.st_size, s.st_mtime_ns)
    return out


def snapshot_changes(before: Snapshot, after: Snapshot) -> list[str]:
    """The entries that appeared, vanished or changed between two snapshots."""
    changes = [f"new: {k}" for k in sorted(after.keys() - before.keys())]
    changes += [f"gone: {k}" for k in sorted(before.keys() - after.keys())]
    changes += [
        f"changed: {k}" for k in sorted(before.keys() & after.keys()) if before[k] != after[k]
    ]
    return changes


def substitute(value: Any, outputs: dict[str, Path]) -> Any:
    """``value`` with every ``{out:NAME}`` replaced by run NAME's output folder."""
    if isinstance(value, str):
        for name, path in outputs.items():
            value = value.replace("{out:" + name + "}", str(path))
        return value
    if isinstance(value, list):
        return [substitute(v, outputs) for v in value]
    if isinstance(value, dict):
        return {k: substitute(v, outputs) for k, v in value.items()}
    return value


def input_paths(value: Any) -> Iterable[Path]:
    """Every absolute path named anywhere in a spec."""
    if isinstance(value, str) and os.path.isabs(value):
        yield Path(value)
    elif isinstance(value, list):
        for v in value:
            yield from input_paths(v)
    elif isinstance(value, dict):
        for v in value.values():
            yield from input_paths(v)


def watched_folders(run: dict[str, Any]) -> list[Path]:
    """The folders a run reads: its ``watch`` list and each input's folder (outermost kept)."""
    found = [Path(w).expanduser() for w in run.get("watch", [])]
    for p in input_paths(run["spec"]):
        if p.exists():
            found.append(p if p.is_dir() else p.parent)
    found = sorted({f.resolve() for f in found}, key=lambda f: len(f.parts))
    kept: list[Path] = []
    for f in found:
        if not any(f == k or k in f.parents for k in kept):
            kept.append(f)
    return kept


def _matches(row: dict[str, str], where: dict[str, str]) -> bool:
    for key, want in where.items():
        have = row.get(key) or ""
        if want.endswith("*") and not have.startswith(want[:-1]):
            return False
        if not want.endswith("*") and have != want:
            return False
    return True


def check_expectation(output: Path, e: dict[str, Any]) -> str | None:
    """None when the output holds the frozen value, else what differs."""
    where = e.get("where", {})
    label = f"{e['file']} {where} {e.get('column', '')}".strip()
    path = output / e["file"]
    if not path.is_file():
        return f"{label}: {e['file']} was not written"
    with open(path, newline="", encoding="utf-8") as fh:
        rows = [r for r in csv.DictReader(fh) if _matches(r, where)]
    agg = e.get("agg", "one")
    if agg == "count":
        return (
            None if len(rows) == e["value"] else f"{label}: {len(rows)} rows, expected {e['value']}"
        )
    if agg == "one" and len(rows) != 1:
        return f"{label}: {len(rows)} matching rows, expected 1"
    values = []
    for r in rows:
        try:
            values.append(float(r[e["column"]]))
        except (KeyError, ValueError):
            return f"{label}: no number in {r.get(e['column'])!r}"
    if not values:
        return f"{label}: no matching rows"
    got = values[0] if agg == "one" else sum(values) / len(values)
    want = float(e["value"])
    tol = float(e.get("rtol", 1e-9)) * abs(want)
    if math.isnan(got) or abs(got - want) > tol:
        return f"{label}: {got:.10g}, expected {want:.10g} (rtol {e.get('rtol', 1e-9)})"
    return None


def run_status(output: Path) -> str | None:
    record = output / "run_config.json"
    if not record.is_file():
        return None
    return json.loads(record.read_text(encoding="utf-8")).get("status")


def command(python: str, kind: str, job_dir: Path, output: Path, spec: dict[str, Any]) -> list[str]:
    """The app's own command line for this job (`fluorostats.gui.jobs.cli_args`)."""
    from fluorostats.gui.jobs import cli_args

    return [python, "-c", CLI, *cli_args(kind, job_dir, output, spec)]  # type: ignore[arg-type]


def environment() -> dict[str, str]:
    from fluorostats.gui.jobs import job_env

    return job_env(os.environ)


def execute(run: dict[str, Any], work: Path, outputs: dict[str, Path], python: str) -> Outcome:
    name = run["name"]
    outcome = Outcome(name)
    job_dir = work / name / "job"
    output = work / name / "output"
    job_dir.mkdir(parents=True)
    outcome.output = output
    spec = substitute(run["spec"], outputs)
    start = time.monotonic()
    try:
        argv = command(python, run["kind"], job_dir, output, spec)
        done = subprocess.run(
            argv,
            env=environment(),
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            timeout=RUN_TIMEOUT_S,
            check=False,
        )
    except subprocess.TimeoutExpired:
        outcome.problems.append(f"still running after {RUN_TIMEOUT_S} s")
        outcome.seconds = time.monotonic() - start
        return outcome
    outcome.seconds = time.monotonic() - start
    (job_dir / "log.txt").write_bytes(done.stdout)
    if done.returncode != 0:
        tail = done.stdout.decode("utf-8", "replace").strip().splitlines()[-3:]
        outcome.problems.append(f"exit {done.returncode}: " + " | ".join(tail))
        return outcome
    want = run.get("status")
    if want and run_status(output) != want:
        outcome.problems.append(f"run_config status {run_status(output)!r}, expected {want!r}")
    for e in run.get("expect", []):
        problem = check_expectation(output, e)
        if problem:
            outcome.problems.append(problem)
    outcome.ok = not outcome.problems
    return outcome


def run_all(
    runs: list[dict[str, Any]], work: Path, python: str, jobs: int
) -> tuple[list[Outcome], list[str]]:
    """Run every run (``after`` ones once theirs passed); return the outcomes and every
    change found in the watched folders."""
    folders = sorted({f for r in runs for f in watched_folders(r)})
    for f in folders:
        if f == work or f in work.parents or work in f.parents:
            raise SystemExit(f"the work folder {work} and the data folder {f} overlap")
    before = {f: snapshot(f) for f in folders}
    outputs = {r["name"]: work / r["name"] / "output" for r in runs}
    futures: dict[str, cf.Future[Outcome]] = {}

    def one(run: dict[str, Any]) -> Outcome:
        first = run.get("after")
        if first:
            if first not in futures:
                return Outcome(run["name"], problems=[f"waits for {first!r}, which is not run"])
            if not futures[first].result().ok:
                return Outcome(run["name"], problems=[f"not run: {first!r} did not pass"])
        try:
            return execute(run, work, outputs, python)
        except Exception as e:  # the smoke itself could not run it: that run fails, not all
            return Outcome(run["name"], problems=[f"could not run: {type(e).__name__}: {e}"])

    with cf.ThreadPoolExecutor(max_workers=max(1, jobs)) as pool:
        for run in runs:  # a run's ``after`` comes earlier in the list, so it starts first
            futures[run["name"]] = pool.submit(one, run)
        outcomes = [futures[r["name"]].result() for r in runs]
    changes = [f"{f}: {c}" for f in folders for c in snapshot_changes(before[f], snapshot(f))]
    return outcomes, changes


def versions() -> str:
    from importlib.metadata import PackageNotFoundError, version

    import fluorostats

    parts = [f"python {sys.version.split()[0]}", f"fluorostats {Path(fluorostats.__file__).parent}"]
    for lib in LIBRARIES:
        try:
            parts.append(f"{lib} {version(lib)}")
        except PackageNotFoundError:
            parts.append(f"{lib} -")
    return ", ".join(parts)


def report(outcomes: list[Outcome], changes: list[str], label: str) -> bool:
    width = max([len(o.name) for o in outcomes] + [4])
    print(f"\nreal-data smoke ({label})")
    for o in outcomes:
        mark = "PASS" if o.ok else "FAIL"
        print(f"  {o.name:<{width}}  {mark}  {o.seconds:7.1f} s")
        for p in o.problems:
            print(f"  {'':<{width}}        {p}")
    guard = "PASS" if not changes else "FAIL"
    print(f"  {'data folders unchanged':<{width}}  {guard}")
    for c in changes[:20]:
        print(f"  {'':<{width}}        {c}")
    if len(changes) > 20:
        print(f"  {'':<{width}}        … and {len(changes) - 20} more")
    return all(o.ok for o in outcomes) and not changes


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--config", help=f"default: ${CONFIG_ENV} or {DEFAULT_CONFIG}")
    ap.add_argument("--only", nargs="+", metavar="NAME", help="these runs (and what they wait for)")
    ap.add_argument("--jobs", type=int, default=2, help="runs at once (default 2)")
    ap.add_argument("--python", default=sys.executable, help="interpreter the runs use")
    ap.add_argument("--label", default="dev", help="name of this environment in the report")
    ap.add_argument("--keep", action="store_true", help="keep the outputs")
    ap.add_argument("--summary", help="write a JSON summary here")
    args = ap.parse_args(argv)

    path = config_path(args.config)
    if not path.is_file():
        print(f"no real-data config at {path} (set {CONFIG_ENV}); nothing run", file=sys.stderr)
        return 2
    runs = json.loads(path.read_text(encoding="utf-8"))["runs"]
    if args.only:
        wanted = set(args.only)
        by_name = {r["name"]: r for r in runs}
        for name in list(wanted):
            while by_name.get(name, {}).get("after"):
                name = by_name[name]["after"]
                wanted.add(name)
        runs = [r for r in runs if r["name"] in wanted]
    print(versions())
    work = Path(tempfile.mkdtemp(prefix="fluorostats-smoke-")).resolve()
    start = time.monotonic()
    outcomes, changes = run_all(runs, work, args.python, args.jobs)
    ok = report(outcomes, changes, f"{args.label}, {time.monotonic() - start:.0f} s")
    if args.summary:
        Path(args.summary).write_text(
            json.dumps(
                {
                    "ok": ok,
                    "runs": [
                        {"name": o.name, "ok": o.ok, "problems": o.problems} for o in outcomes
                    ],
                    "data_changes": changes,
                },
                indent=1,
            ),
            encoding="utf-8",
        )
    if ok and not args.keep:
        shutil.rmtree(work, ignore_errors=True)
    else:
        print(f"outputs kept in {work}")
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
