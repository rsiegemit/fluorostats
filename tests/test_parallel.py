"""Tests for fluorostats.parallel: worker count, ordered process map, thread map."""

from __future__ import annotations

import os
import warnings

import numpy as np
import pytest

from fluorostats import parallel


# Work items for the process pool: module level, so spawned workers can import them.
def _square_after(x, delay):
    import time

    time.sleep(delay)
    return x * x


def _warn_and_return(x):
    warnings.warn(f"item {x}", RuntimeWarning)
    return x


def _fail_on_odd(x):
    if x % 2:
        raise ValueError(f"item {x} failed")
    return x


def _thread_budget():
    return parallel._thread_budget


def _native_threads():
    return {v: os.environ.get(v) for v in parallel.NATIVE_THREADS}


def _killed(x):
    import signal

    if x == 1:
        os.kill(os.getpid(), signal.SIGKILL)  # as an outside watchdog or the OOM killer does
    return x


def _backend():
    import matplotlib

    return matplotlib.get_backend().lower()


def test_explicit_worker_count_is_taken_as_given(tmp_path):
    assert parallel.resolve_workers(3, []) == 3
    assert parallel.resolve_workers(1, [tmp_path / "a.tif"] * 8) == 1


def test_auto_is_capped_by_cores_stacks_and_memory(tmp_path, monkeypatch):
    f = tmp_path / "a.tif"
    f.write_bytes(b"x" * 1000)
    peak = parallel.PEAK_BYTES_PER_FILE_BYTE * 1000
    monkeypatch.setattr(os, "cpu_count", lambda: 8)
    monkeypatch.setattr(parallel, "physical_memory_bytes", lambda: 100 * peak)
    assert parallel.resolve_workers("auto", [f] * 3) == 3  # stacks
    assert parallel.resolve_workers("auto", [f] * 20) == 8  # cores
    monkeypatch.setattr(parallel, "physical_memory_bytes", lambda: int(5 * peak / 0.5))
    assert parallel.resolve_workers("auto", [f] * 20) == 5  # memory: half of RAM / peak
    monkeypatch.setattr(parallel, "physical_memory_bytes", lambda: peak)
    assert parallel.resolve_workers("auto", [f] * 20) == 1  # never below one
    monkeypatch.setattr(parallel, "physical_memory_bytes", lambda: None)
    assert parallel.resolve_workers("auto", [f] * 20) == 1  # memory unknown: one
    assert parallel.resolve_workers("auto", []) == 1


def test_input_bytes_counts_files_companion_planes_and_folders(tmp_path):
    (tmp_path / "a.tif").write_bytes(b"x" * 10)
    (tmp_path / "s.oif").write_bytes(b"x" * 3)
    planes = tmp_path / "s.oif.files"
    planes.mkdir()
    (planes / "p1.tif").write_bytes(b"x" * 100)
    folder = tmp_path / "keyence"
    (folder / "sub").mkdir(parents=True)
    (folder / "sub" / "z1.tif").write_bytes(b"x" * 7)
    assert parallel.input_bytes(tmp_path / "a.tif") == 10
    assert parallel.input_bytes(tmp_path / "s.oif") == 103
    assert parallel.input_bytes(folder) == 7
    assert parallel.input_bytes(tmp_path / "missing.tif") == 0


def test_input_bytes_counts_a_compressed_tiff_at_its_size_in_memory(tmp_path):
    """auto's memory cap is per byte the stack takes once read: a compressed TIFF (or a
    folder of them, as a Keyence export) counts at its decoded size, never less than on disk."""
    import numpy as np
    import tifffile

    flat = np.zeros((4, 64, 64), np.uint16)  # 32 KiB decoded, a few hundred bytes deflated
    tifffile.imwrite(tmp_path / "packed.tif", flat, compression="zlib")
    tifffile.imwrite(tmp_path / "plain.tif", flat)
    assert (tmp_path / "packed.tif").stat().st_size < flat.nbytes
    assert parallel.input_bytes(tmp_path / "packed.tif") == flat.nbytes
    plain = (tmp_path / "plain.tif").stat().st_size
    assert parallel.input_bytes(tmp_path / "plain.tif") == plain  # header included
    folder = tmp_path / "export"
    folder.mkdir()
    for z in range(3):
        tifffile.imwrite(folder / f"Image _Z{z + 1:03d}_CHF.tif", flat[:2], compression="zlib")
    (folder / "Image .gci").write_bytes(b"x" * 5)
    assert parallel.input_bytes(folder) == 3 * flat[:2].nbytes + 5


def test_physical_memory_is_reported_or_none(monkeypatch):
    assert parallel.physical_memory_bytes() > 0  # Linux and macOS report it

    def unsupported(name):
        raise ValueError(name)

    monkeypatch.setattr(os, "sysconf", unsupported)
    assert parallel.physical_memory_bytes() is None  # no sysconf and no Windows API


def test_windows_memory_comes_from_global_memory_status(monkeypatch):
    """Windows has no sysconf: its total memory comes from GlobalMemoryStatusEx, so
    lab PCs still run several stacks at once."""
    import ctypes
    from types import SimpleNamespace

    def unsupported(name):
        raise ValueError(name)

    class Kernel32:
        ok = 1

        def GlobalMemoryStatusEx(self, ref):
            ref._obj.total = 16 << 30
            return self.ok

    kernel = Kernel32()
    monkeypatch.setattr(os, "sysconf", unsupported)
    monkeypatch.setattr(ctypes, "windll", SimpleNamespace(kernel32=kernel), raising=False)
    assert parallel.physical_memory_bytes() == 16 << 30
    kernel.ok = 0  # the call failed
    assert parallel.physical_memory_bytes() is None


def test_one_worker_is_a_plain_loop_announcing_each_item_as_it_starts_on_a_terminal():
    seen = []

    def fn(x):
        seen.append(("run", x))
        return -x

    out = parallel.map_stacks(fn, [(1,), (2,)], 1, lambda i: seen.append(("start", i)), after=False)
    assert out == [-1, -2]
    assert seen == [("start", 0), ("run", 1), ("start", 1), ("run", 2)]


# a stack's line counts it measured to whoever reads the log (the GUI's: its progress, its rows, its time left): with one worker
# it came as the stack started, so a one-stack run was "1 of 1 stacks measured" while it measured, and a note the stack wrote
# ("background removed from 139 of 180 planes") read as a later one's
def test_one_worker_announces_each_item_as_it_finishes_when_the_output_is_a_pipe():
    seen = []

    def fn(x):
        seen.append(("run", x))
        return -x

    out = parallel.map_stacks(fn, [(1,), (2,)], 1, lambda i: seen.append(("done", i)), after=True)
    assert out == [-1, -2]
    assert seen == [("run", 1), ("done", 0), ("run", 2), ("done", 1)]
    # by the output when it is not said: pytest's is not a terminal
    seen.clear()
    parallel.map_stacks(fn, [(3,)], 1, lambda i: seen.append(("done", i)))
    assert seen == [("run", 3), ("done", 0)]


def test_one_worker_announces_as_it_starts_where_the_output_is_a_terminal(monkeypatch):
    seen = []
    monkeypatch.setattr(parallel.sys.stdout, "isatty", lambda: True, raising=False)
    parallel.map_stacks(
        lambda x: seen.append(("run", x)), [(1,)], 1, lambda i: seen.append(("start", i))
    )
    assert seen == [("start", 0), ("run", 1)]


def test_a_stack_that_raises_is_not_announced_either_way():
    seen = []

    def fn(x):
        raise ValueError("no")

    with pytest.raises(ValueError):
        parallel.map_stacks(fn, [(1,)], 1, seen.append, after=True)
    assert seen == []


def test_workers_return_results_in_input_order_and_announce_each():
    announced = []
    # the first item finishes last, so completion order differs from input order
    args = [(i, 0.6 if i == 0 else 0.0) for i in range(4)]
    out = parallel.map_stacks(_square_after, args, 2, announced.append)
    assert out == [0, 1, 4, 9]
    assert sorted(announced) == [0, 1, 2, 3]


def test_worker_warnings_are_reissued_in_input_order():
    with warnings.catch_warnings(record=True) as caught:
        warnings.simplefilter("always")
        out = parallel.map_stacks(_warn_and_return, [(0,), (1,), (2,)], 2, lambda i: None)
    assert out == [0, 1, 2]
    # only the items' warnings: the garbage collector may add others (ResourceWarning)
    ours = [w for w in caught if str(w.message).startswith("item ")]
    assert [str(w.message) for w in ours] == ["item 0", "item 1", "item 2"]
    assert all(w.category is RuntimeWarning for w in ours)


def _warn_same(x):
    warnings.warn("the same for every item", RuntimeWarning)
    return x


def test_a_repeated_worker_warning_is_shown_once_as_in_one_process():
    with warnings.catch_warnings(record=True) as caught:
        warnings.simplefilter("default")
        parallel.map_stacks(_warn_same, [(0,), (1,), (2,)], 2, lambda i: None)
    assert [str(w.message) for w in caught].count("the same for every item") == 1


def _fail_on_one(x, delay):
    import time

    if x == 1:
        raise ValueError("item 1 failed")
    time.sleep(delay)
    return x


def test_the_first_failing_item_in_input_order_raises_and_later_items_are_cancelled():
    announced = []
    # item 0 is still running when item 1 fails; the queued items are then cancelled
    args = [(i, 1.0 if i == 0 else 0.3) for i in range(12)]
    with pytest.raises(ValueError, match="item 1 failed"):
        parallel.map_stacks(_fail_on_one, args, 2, announced.append)
    assert 0 in announced and 1 not in announced  # failures are not announced
    assert 11 not in announced  # not started when item 1 failed: cancelled
    with pytest.raises(ValueError, match="item 1 failed"):
        parallel.map_stacks(_fail_on_odd, [(i,) for i in range(4)], 2, lambda i: None)


def test_workers_share_the_cores_out_as_thread_budgets():
    out = parallel.map_stacks(_thread_budget, [(), ()], 2, lambda i: None)
    assert out == [max(1, (os.cpu_count() or 1) // 2)] * 2
    assert parallel._thread_budget is None  # this process keeps every core


def test_workers_native_thread_pools_keep_to_their_share_of_the_cores(monkeypatch):
    # a worker's BLAS / OpenMP pool sized itself to every core (127 threads each on a 240-core
    # box), so workers x cores threads ran, and a watchdog took the workers for runaways
    for v in parallel.NATIVE_THREADS:
        monkeypatch.delenv(v, raising=False)
    share = str(max(1, (os.cpu_count() or 1) // 2))
    out = parallel.map_stacks(_native_threads, [(), ()], 2, lambda i: None)
    assert out == [dict.fromkeys(parallel.NATIVE_THREADS, share)] * 2
    assert all(v not in os.environ for v in parallel.NATIVE_THREADS)  # this process: as it was
    # a size the user set is theirs
    monkeypatch.setenv("OMP_NUM_THREADS", "1")
    got = parallel.map_stacks(_native_threads, [(), ()], 2, lambda i: None)[0]
    assert got["OMP_NUM_THREADS"] == "1" and got["OPENBLAS_NUM_THREADS"] == share


def test_a_worker_killed_from_outside_is_said_plainly():
    # the tables are written after every stack; overlays and labels of finished stacks may be there
    with pytest.raises(parallel.WorkerLost, match="stopped from outside") as e:
        parallel.map_stacks(_killed, [(0,), (1,), (2,)], 2, lambda i: None)
    assert "no table was written; overlays or labels of finished stacks may exist" in str(e.value)
    assert "nothing was written" not in str(e.value)


def test_callers_in_threads_each_give_their_workers_their_own_share(monkeypatch):
    # the share was set in this process's environment and taken back by whichever caller ended
    # first: a second caller's workers could start with its share, or with none
    import threading

    for v in parallel.NATIVE_THREADS:
        monkeypatch.delenv(v, raising=False)
    cpus = os.cpu_count() or 1
    got: dict = {}

    def call(workers):
        out = parallel.map_stacks(_native_threads, [()] * (workers + 1), workers, lambda i: None)
        got[workers] = {o["OPENBLAS_NUM_THREADS"] for o in out}

    threads = [threading.Thread(target=call, args=(w,)) for w in (2, 3, 4, 5)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    assert got == {w: {str(max(1, cpus // w))} for w in (2, 3, 4, 5)}
    assert all(v not in os.environ for v in parallel.NATIVE_THREADS)


def test_workers_draw_figures_to_files_with_the_agg_backend(monkeypatch):
    monkeypatch.setenv("MPLBACKEND", "pdf")  # inherited by the workers; init_worker replaces it
    assert parallel.map_stacks(_backend, [(), ()], 2, lambda i: None) == ["agg", "agg"]
    try:
        parallel.init_worker(3)  # this process (the workers' coverage is not measured)
        assert os.environ["MPLBACKEND"] == "Agg" and parallel._thread_budget == 3
    finally:
        parallel.set_thread_budget(None)


def test_run_recording_warnings_returns_the_value_or_the_error_with_warnings():
    ok, value, caught = parallel.run_recording_warnings(_warn_and_return, (5,))
    assert ok and value == 5 and "item 5" in [str(w.message) for w in caught]
    ok, error, caught = parallel.run_recording_warnings(_fail_on_odd, (3,))
    assert not ok and isinstance(error, ValueError)
    assert not [w for w in caught if str(w.message).startswith("item ")]


class _Unpicklable(UserWarning):
    def __reduce__(self):
        raise TypeError("cannot pickle")


def _warn_holding_a_file(path):
    # an unclosed file's ResourceWarning carries the file as its source, which cannot be pickled
    handle = open(path, "rb")  # noqa: SIM115
    warnings.warn("unclosed file", ResourceWarning, source=handle)
    warnings.warn(_Unpicklable("a message no process can receive"))
    handle.close()
    raise ValueError(f"{path}: the file cannot be read")


def test_a_workers_warnings_reach_the_parent_whatever_they_hold(tmp_path):
    # r14 corr H-B: a warning holding an open file failed the whole run under several workers
    import pickle

    bad = tmp_path / "bad.png"
    bad.write_bytes(b"x")
    ok, error, caught = parallel.run_recording_warnings(_warn_holding_a_file, (bad,))
    assert not ok and isinstance(error, ValueError)
    pickle.loads(pickle.dumps((ok, error, caught)))
    assert [str(w.message) for w in caught] == ["unclosed file", "a message no process can receive"]
    assert all(w.source is None for w in caught)
    with pytest.raises(ValueError, match="cannot be read"):
        parallel.map_stacks(_warn_holding_a_file, [(bad,), (bad,)], 2, lambda i: None)


def test_map_slices_matches_the_plain_loop_with_and_without_threads():
    planes = np.random.default_rng(0).random((6, 32, 32))

    def blur(p, s):
        from scipy import ndimage as ndi

        return ndi.gaussian_filter(p, s)

    args = [(p, 2.0) for p in planes]
    expected = [blur(*a) for a in args]
    try:
        parallel.set_thread_budget(4)
        threaded = parallel.map_slices(blur, args)
        parallel.set_thread_budget(1)
        single = parallel.map_slices(blur, args)
    finally:
        parallel.set_thread_budget(None)
    assert all(np.array_equal(a, b) for a, b in zip(threaded, expected))
    assert all(np.array_equal(a, b) for a, b in zip(single, expected))


def test_while_a_pool_runs_sigterm_exits_through_python_and_is_then_restored():
    import signal
    import threading

    before = signal.getsignal(signal.SIGTERM)
    with parallel._stop_cleanly():
        handler = signal.getsignal(signal.SIGTERM)
        assert callable(handler)
        with pytest.raises(SystemExit) as stopped:
            handler(signal.SIGTERM, None)
        assert stopped.value.code == 128 + signal.SIGTERM
    assert signal.getsignal(signal.SIGTERM) == before
    # off the main thread no handler can be set: the pool runs as it did
    seen = []

    def in_thread():
        with parallel._stop_cleanly():
            seen.append(signal.getsignal(signal.SIGTERM))

    t = threading.Thread(target=in_thread)
    t.start()
    t.join()
    assert seen == [before]


_STOPPED_RUN = """
from fluorostats import parallel
from test_parallel import _square_after
print("started", flush=True)
parallel.map_stacks(_square_after, [(i, 30.0) for i in range(4)], 2, lambda i: None)
"""


@pytest.mark.skipif(os.name == "nt", reason="process groups and SIGTERM are POSIX")
def test_a_stopped_run_closes_its_pool_and_leaks_no_semaphores():
    """Stop (SIGTERM to the run's process group, as the GUI's Stop sends) ends the run
    cleanly: the pool's semaphores are released, so Python's resource tracker has no
    "leaked semaphore objects" warning for the log."""
    import signal
    import subprocess
    import sys
    import time
    from pathlib import Path

    tests = Path(__file__).parent
    env = {**os.environ, "PYTHONPATH": os.pathsep.join([str(tests.parent / "src"), str(tests)])}
    proc = subprocess.Popen(
        [sys.executable, "-c", _STOPPED_RUN],
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        env=env,
        start_new_session=True,
    )
    assert proc.stdout is not None and proc.stdout.readline().strip() == b"started"
    time.sleep(3.0)  # the workers are spawned and busy
    os.killpg(proc.pid, signal.SIGTERM)
    out, _ = proc.communicate(timeout=60)
    assert proc.returncode != 0
    assert b"leaked semaphore" not in out, out.decode(errors="replace")
