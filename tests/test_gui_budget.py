"""A preview's predicted memory: what each analysis adds, and the region that fits."""

import numpy as np

from fluorostats import parallel, preprocess
from fluorostats.gui import budget

KEYENCE = (2, 106, 2748, 3664)  # a real-size BZ-X tube field


def test_quant3d_keeps_its_denoised_copy_in_memory_only_while_small(monkeypatch):
    small = budget.peak_bytes("quant3d", (1, 4, 64, 64), 2, 1)
    monkeypatch.setattr(preprocess, "DISK_BACKED_BYTES", 0)  # every denoised copy on disk
    assert small - budget.peak_bytes("quant3d", (1, 4, 64, 64), 2, 1) == 8 * 4 * 64 * 64


def test_a_small_stack_is_said_to_need_what_it_adds_not_the_programs_memory():
    """A 330 KB stack (10 x 128 x 128 uint16): about 3 MB beyond the program, not ~318 MB."""
    e = budget.estimate("domains", (1, 10, 128, 128), 2, 2)
    assert e.analysis_bytes == e.peak_bytes - budget.FIXED_BYTES
    assert 10 * 128 * 128 * 2 < e.analysis_bytes < 4 * 2**20


def test_pooling_shrinks_the_analysis_but_adds_its_pooled_copy():
    full = budget.peak_bytes("quant3d", KEYENCE, 2, 1)
    pooled = budget.peak_bytes("quant3d", KEYENCE, 2, 2)
    grid = 106 * 1374 * 1832
    loaded = 2 * 106 * 2748 * 3664 * 2
    assert pooled < full
    # 2.1 GB of float64 denoised copy: above the limit, so on disk, not counted
    assert pooled == budget.FIXED_BYTES + loaded + int((8.0 + 4 * 2) * grid)


def test_a_stack_too_large_gets_the_smallest_pooling_and_a_central_region_that_fit(monkeypatch):
    monkeypatch.setattr(parallel, "physical_memory_bytes", lambda: 16 * 2**30)
    e = budget.estimate("quant3d", KEYENCE, 2, 1)
    assert not e.fits and e.limit_bytes == 8 * 2**30 and e.peak_bytes > e.limit_bytes
    assert e.downsample_xy is not None and e.downsample_xy > 1
    assert budget.peak_bytes("quant3d", KEYENCE, 2, e.downsample_xy) <= e.limit_bytes
    y0, y1, x0, x1 = e.region
    part = (2, 106, y1 - y0, x1 - x0)
    loaded = 2 * int(np.prod(KEYENCE[1:])) * 2
    analysis = budget.peak_bytes("quant3d", part, 2, 1) - 2 * int(np.prod(part[1:])) * 2
    assert analysis + loaded <= e.limit_bytes  # the region fits beside the loaded stack
    assert 0 < y0 < y1 < 2748 and 0 < x0 < x1 < 3664
    assert abs((y0 + y1) / 2 - 2748 / 2) <= 1 and abs((x0 + x1) / 2 - 3664 / 2) <= 1
    assert e.region_seconds is not None and 0 < e.region_seconds < e.seconds
