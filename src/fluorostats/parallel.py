"""Independent work run concurrently: whole stacks in worker processes, slices in threads.

Nothing here can change a result. Each work item is computed exactly as it would
be alone, and results come back in input order, so a table written from them is
byte-identical whatever the worker or thread count (EXP-4).

`resolve_workers` turns the command line's ``--workers`` (a count or ``"auto"``)
into a process count, `map_stacks` analyses stacks in that many processes, and
`map_slices` runs a per-slice function in threads, sharing the cores out so that
processes x threads does not exceed them.
"""

from __future__ import annotations

import contextlib
import contextvars
import math
import multiprocessing
import os
import pickle
import signal
import sys
import threading
import warnings
from collections.abc import Callable, Iterator, Sequence
from concurrent.futures import Future, ProcessPoolExecutor, ThreadPoolExecutor, as_completed
from concurrent.futures.process import BrokenProcessPool
from pathlib import Path
from typing import Any

from . import notes

AUTO = "auto"
# Peak resident memory of a process analysing one stack, as a multiple of the stack's
# size on disk: the largest of the drivers' measured peaks. Measured with /usr/bin/time -l
# (macOS; peak RSS of the whole process, interpreter and imports included) analysing one
# 100 x 512 x 512 uint16 Olympus .oib stack (54.1 MB): domains 1.81 GB (34x; 2.94 GB, 54x,
# with the figures its worker draws), depth with surface detection 1.45 GB (27x), quant3d
# with the skeleton 3.01 GB (56x). Compressed files take more memory than this predicts;
# give them an explicit --workers.
PEAK_BYTES_PER_FILE_BYTE = 56
# The share of physical memory that auto's workers may fill together, leaving the
# rest to the system, the parent process and whatever else the machine runs.
MEMORY_FRACTION = 0.5

# Threads each process may use for per-slice work; set in each worker process so
# that workers x threads stays within the cores (None: all cores, one process).
_thread_budget: int | None = None


def resolve_workers(requested: int | str, paths: Sequence[Path]) -> int:
    """The number of processes to analyse ``paths`` with (at least 1).

    An integer is taken as given. ``"auto"`` is the smallest of the CPU count, the
    number of stacks and the memory cap ``MEMORY_FRACTION`` x physical memory //
    (``PEAK_BYTES_PER_FILE_BYTE`` x the largest stack's `input_bytes`); without a
    known physical memory size (e.g. Windows) the cap is 1.
    """
    if requested != AUTO:
        return int(requested)
    if not paths:
        return 1
    peak = PEAK_BYTES_PER_FILE_BYTE * max(max(input_bytes(Path(p)) for p in paths), 1)
    memory = physical_memory_bytes()
    cap = 1 if memory is None else int(MEMORY_FRACTION * memory) // peak
    return max(1, min(os.cpu_count() or 1, len(paths), cap))


def input_bytes(path: Path) -> int:
    """Bytes a stack occupies: a file (with an OIF's ``<name>.files`` planes) or a
    folder-format volume (every file in it, e.g. a Keyence export's slices); 0 for a path
    that is not there. A TIFF counts at its decoded size when that is larger than on disk
    (compressed), so a compressed stack is not taken for a small one."""
    if path.is_dir():
        return sum(_file_bytes(f) for f in path.rglob("*") if f.is_file())
    if not path.is_file():
        return 0
    companion = path.with_name(path.name + ".files")
    return _file_bytes(path) + (input_bytes(companion) if companion.is_dir() else 0)


def _file_bytes(path: Path) -> int:
    """A file's size on disk, or a TIFF's decoded size (its first series, read from the
    header only) when larger."""
    disk = path.stat().st_size
    if path.suffix.lower() not in (".tif", ".tiff"):
        return disk
    import tifffile  # only when a TIFF is sized

    try:
        with tifffile.TiffFile(path) as tif:
            series = tif.series[0]
            decoded = math.prod(series.shape) * series.dtype.itemsize
    except (tifffile.TiffFileError, OSError, ValueError, IndexError):
        return disk  # not a readable TIFF: the reader will say so
    return max(disk, decoded)


def physical_memory_bytes() -> int | None:
    """Total physical memory, or None where the platform does not report it."""
    try:
        return os.sysconf("SC_PHYS_PAGES") * os.sysconf("SC_PAGE_SIZE")
    except (AttributeError, ValueError, OSError):  # no sysconf (Windows) or no such name
        return _windows_memory_bytes()


def _windows_memory_bytes() -> int | None:
    """Total physical memory on Windows (GlobalMemoryStatusEx), else None: most lab PCs
    run Windows, where an unknown memory would leave every run on one worker."""
    import ctypes  # Windows only; imported here so other platforms never load it

    class _MemoryStatus(ctypes.Structure):
        _fields_ = [("length", ctypes.c_ulong), ("load", ctypes.c_ulong)] + [
            (name, ctypes.c_ulonglong)
            for name in (
                "total",
                "avail",
                "page_total",
                "page_avail",
                "virt_total",
                "virt_avail",
                "ext",
            )
        ]

    windll = getattr(ctypes, "windll", None)
    if windll is None:
        return None
    status = _MemoryStatus()
    status.length = ctypes.sizeof(_MemoryStatus)
    if not windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(status)):
        return None
    return int(status.total)


# The native thread pools a worker sizes from these when its libraries load (OpenBLAS, MKL,
# OpenMP): unset, each takes every core, so workers x cores threads would run.
NATIVE_THREADS = ("OMP_NUM_THREADS", "OPENBLAS_NUM_THREADS", "MKL_NUM_THREADS")


class WorkerLost(RuntimeError):
    """A worker process was stopped from outside (killed, or out of memory) mid-run."""


# Held while a pool's workers start with the share `_native_threads` sets: callers of
# `map_stacks` in several threads each start theirs with their own share.
_STARTING = threading.Lock()


@contextlib.contextmanager
def _native_threads(threads: int) -> Iterator[None]:
    """While a pool starts its workers, their native thread pools are ``threads`` each (one
    the user set is left as set); this process's environment is then as it was. One caller
    at a time (`_STARTING`), and only while its workers start."""
    with _STARTING:
        given = [v for v in NATIVE_THREADS if v not in os.environ]
        # exception CFG-3: spawned workers read the size from the environment they start with
        os.environ.update(dict.fromkeys(given, str(threads)))
        try:
            yield
        finally:
            for v in given:
                os.environ.pop(v, None)


def map_stacks(
    fn: Callable[..., Any],
    args: Sequence[tuple],
    workers: int,
    announce: Callable[[int], None],
    *,
    after: bool | None = None,
) -> list:
    """``[fn(*a) for a in args]``, in ``workers`` processes when more than 1.

    ``announce(i)`` is called (in this process) as item ``i`` finishes with several
    workers. With one it is called as the item starts when a terminal is read (which
    stack is being measured now), and as it finishes when the output is a pipe or a file
    (the GUI's log, which counts a stack measured when its line is written), as with
    several: ``after`` says which, ``None`` by the output. With one worker everything
    runs here, in order, exactly as a plain loop. With several, ``fn`` must be a module-level
    function (processes are spawned, as on Windows and macOS); warnings raised in a
    worker are re-issued here in input order (a repeat from the same line shown once,
    as the default warning filter shows it in one process), and the first item in input order
    that raised has its error raised here (items after it are cancelled if not
    started; their results are discarded). Each worker's native thread pools keep to its
    share of the cores (`NATIVE_THREADS`); a worker stopped from outside raises `WorkerLost`.
    """
    if workers <= 1 or len(args) <= 1:
        late = after if after is not None else not sys.stdout.isatty()
        out = []
        for i, a in enumerate(args):
            if not late:
                announce(i)
            out.append(fn(*a))
            if late:
                announce(i)
        return out
    threads = max(1, (os.cpu_count() or 1) // workers)
    context = multiprocessing.get_context("spawn")
    with (
        _stop_cleanly(),
        ProcessPoolExecutor(
            workers, mp_context=context, initializer=init_worker, initargs=(threads,)
        ) as pool,
    ):
        with _native_threads(threads):  # the workers start as the items are submitted
            futures = [pool.submit(run_recording_warnings, fn, a) for a in args]
        try:
            _follow(futures, announce)
        except BrokenProcessPool as e:
            raise WorkerLost(
                "a worker process was stopped from outside before it finished (killed, or "
                "the computer ran out of memory); no table was written; overlays or labels of "
                "finished stacks may exist. Run it again, with "
                "fewer stacks at a time (--workers) if it happens again"
            ) from e
    registry: dict = {}  # what the warning filters have shown, across the items
    return [_unwrap(f, registry) for f in futures]


@contextlib.contextmanager
def _stop_cleanly() -> Iterator[None]:
    """While a pool runs, SIGTERM (a run stopped from the GUI, which signals its whole
    process group) exits through Python rather than at once: the pool is shut down and
    its semaphores released, so the resource tracker has no leak to warn about."""
    if os.name == "nt" or threading.current_thread() is not threading.main_thread():
        yield  # no SIGTERM on Windows; a signal handler is set in the main thread only
        return

    def stop(signum: int, _frame: Any) -> None:
        raise SystemExit(128 + signum)

    previous = signal.signal(signal.SIGTERM, stop)
    try:
        yield
    finally:
        signal.signal(signal.SIGTERM, previous)


def _follow(futures: list[Future], announce: Callable[[int], None]) -> None:
    """Announce each item as it finishes; after a failure, cancel the items after it."""
    index = {f: i for i, f in enumerate(futures)}
    for f in as_completed(futures):
        if f.cancelled():
            continue
        ok, _, _ = f.result()
        if ok:
            announce(index[f])
        else:
            for later in futures[index[f] + 1 :]:
                later.cancel()


def _unwrap(f: Future, registry: dict) -> Any:
    """A finished item's result, after re-issuing its warnings; its error, raised."""
    ok, value, caught = f.result()
    for w in caught:
        warnings.warn_explicit(w.message, w.category, w.filename, w.lineno, registry=registry)
    if not ok:
        raise value
    return value


def run_recording_warnings(fn: Callable[..., Any], a: tuple) -> tuple[bool, Any, list]:
    """``(True, fn(*a), warnings)``, or ``(False, the exception, warnings)``: what a
    worker process sends back, so its warnings and its error reach the parent."""
    with warnings.catch_warnings(record=True) as caught, notes.collecting(caught):
        warnings.simplefilter("always")  # another library's warnings, in the same list
        try:
            value = fn(*a)
        # exception ERR-2: the error is not swallowed; the parent raises it (_unwrap)
        except Exception as e:
            return False, e, portable(caught)
    return True, value, portable(caught)


def portable(caught: list[warnings.WarningMessage]) -> list[warnings.WarningMessage]:
    """``caught`` as a worker process can send it back: each warning's message, category
    and place, never its ``source`` or ``file`` (an unclosed file's ResourceWarning holds
    the open file, which cannot be pickled: one would fail the whole run),
    and a message that cannot be pickled as its text."""
    out = []
    for w in caught:
        message = w.message
        try:
            pickle.dumps(message)
        except Exception:  # exception ERR-2: an object no process can receive, sent as text
            message = str(w.message)
        out.append(warnings.WarningMessage(message, w.category, w.filename, w.lineno))
    return out


def init_worker(threads: int | None) -> None:
    """Set up a worker process: its thread budget, and matplotlib's file-writing Agg
    backend, so a worker that draws figures opens no window (matplotlib is not loaded
    in a fresh worker yet, so it reads the variable when it is)."""
    set_thread_budget(threads)
    os.environ["MPLBACKEND"] = "Agg"


def set_thread_budget(threads: int | None) -> None:
    """Let this process use ``threads`` threads for `map_slices` (None: every core)."""
    global _thread_budget
    _thread_budget = threads


def map_slices(fn: Callable[..., Any], args: Sequence[tuple]) -> list:
    """``[fn(*a) for a in args]`` in threads (this process's thread budget), in order.

    For per-slice work that releases the GIL (scipy.ndimage filters); each call is
    independent, so the result is the same as the plain loop's.
    """
    threads = min(len(args), _thread_budget or os.cpu_count() or 1)
    if threads <= 1:
        return [fn(*a) for a in args]
    # each slice runs in a copy of this call's context, taken here: its notes are this call's
    with ThreadPoolExecutor(threads) as pool:
        futures = [pool.submit(contextvars.copy_context().run, fn, *a) for a in args]
        return [f.result() for f in futures]


__all__ = [
    "AUTO",
    "MEMORY_FRACTION",
    "PEAK_BYTES_PER_FILE_BYTE",
    "init_worker",
    "input_bytes",
    "map_slices",
    "map_stacks",
    "physical_memory_bytes",
    "resolve_workers",
    "run_recording_warnings",
    "set_thread_budget",
]
