"""Synthetic Live/Dead stacks and manifests the viability tests share."""

import json
from pathlib import Path

import numpy as np


def blob_stack(n_live, n_dead, z=4, size=96, seed=0):
    """Synthetic 2-channel (C,Z,Y,X) stack with n_live green + n_dead red blobs."""
    rng = np.random.default_rng(seed)
    vol = np.zeros((2, z, size, size), np.float32)
    yy, xx = np.mgrid[0:size, 0:size]

    def stamp(ch, n):
        for _ in range(n):
            cy, cx = rng.integers(8, size - 8, 2)
            blob = np.exp(-((yy - cy) ** 2 + (xx - cx) ** 2) / (2 * 3.0**2))
            vol[ch, z // 2] += 4000 * blob

    stamp(0, n_live)  # live channel
    stamp(1, n_dead)  # dead channel
    vol += rng.normal(30, 5, vol.shape)  # mild background
    return np.clip(vol, 0, None)


def two_group_manifest(tmp: Path) -> Path:
    groups = []
    specs = {
        "sparse": [(5, 5, 1), (6, 4, 2), (4, 6, 3)],
        "dense": [(40, 5, 4), (44, 6, 5), (38, 4, 6)],
    }
    for gname, stacks in specs.items():
        entries = []
        for nl, nd, seed in stacks:
            p = tmp / f"{gname}_{seed}.npy"
            np.save(p, blob_stack(nl, nd, seed=seed))
            entries.append({"label": f"{gname} #{seed}", "path": str(p)})
        groups.append({"name": gname, "stacks": entries})
    man = {
        "title": "synthetic",
        "live_channel": 0,
        "dead_channel": 1,
        "seg": {"method": "otsu", "min_size": 5},
        "count_method": "all",
        "output_dir": str(tmp / "out"),
        "groups": groups,
    }
    mp = tmp / "manifest.json"
    mp.write_text(json.dumps(man))
    return mp


def stack_cfg(**kw):
    return {
        "live_channel": 0,
        "dead_channel": 1,
        "seg": {"method": "otsu", "min_size": 5},
        "count_method": "cc",
        **kw,
    }


def one_stack_manifest(tmp_path, **over):
    p = tmp_path / "s.npy"
    np.save(p, blob_stack(3, 3))
    man = {
        "live_channel": 0,
        "dead_channel": 1,
        "count_method": "cc",
        "output_dir": str(tmp_path / "o"),
        "groups": [{"name": "g", "stacks": [{"label": "s", "path": str(p)}]}],
        **over,
    }
    mp = tmp_path / "m.json"
    mp.write_text(json.dumps(man))
    return mp
