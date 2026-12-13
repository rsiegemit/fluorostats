"""What a `viability_batch` run reports beside its main tables: the per-depth tables
(``depth_profile``), the stacks whose channels look swapped or were taken by a laser line
or colour alone, and the console summary of the groups and their contrasts."""

from __future__ import annotations

import csv
from pathlib import Path

import numpy as np

from . import stats
from .depth_contrasts import by_group
from .depth_tables import common_grid
from .manifest import ROLE_PRIMARY

# The per-depth columns of `viability.viability_depth_profile` (depth_profile tables).
DEPTH_COLUMNS = ("live_by_z", "dead_by_z", "viability_by_z")
# The key of `analyse_stack`'s result holding the roles taken by a laser line or colour
# alone (`viability.imaged_as_only`): recorded with the run, never a table column.
IMAGED_AS_ONLY = "imaged_as_only"


def write_depth_tables(out: Path, profiles: list[tuple[str, str, dict]], groups: list[str]) -> None:
    """``viability_depth_per_stack.csv`` and ``viability_depth_group.csv`` (module
    docstring) from ``(group, stack, profile)`` triples, ``profile`` being
    `analyse_stack`'s `DEPTH_PROFILE` value."""
    with open(out / "viability_depth_per_stack.csv", "w", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        w.writerow(["group", "stack", "z_index", "depth_um", *DEPTH_COLUMNS])
        for g, label, p in profiles:
            for i, z in enumerate(p["depth_um"]):
                w.writerow([g, label, i, f"{z:.4g}", *(f"{p[c][i]:.6g}" for c in DEPTH_COLUMNS)])
    stat_cols = [f"{c}_{s}" for c in DEPTH_COLUMNS for s in ("mean", "sem")]
    with open(out / "viability_depth_group.csv", "w", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        w.writerow(["group", "n_stacks", "depth_um", *stat_cols])
        for g in groups:
            mine = [p for pg, _, p in profiles if pg == g]
            if not mine:  # every stack of the group is aux
                continue
            grid = common_grid([{**p, "max_depth_um": float(p["depth_um"][-1])} for p in mine])
            d = {
                c: stats.describe([np.interp(grid, p["depth_um"], p[c]) for p in mine], axis=0)
                for c in DEPTH_COLUMNS
            }
            for i, z in enumerate(grid):
                vals = [f"{d[c][s][i]:.6g}" for c in DEPTH_COLUMNS for s in ("mean", "sem")]
                w.writerow([g, len(mine), f"{z:.4g}", *vals])


def channel_flags(rows: list[dict]) -> list[dict]:
    """The stacks of a run whose live or dead channel no channel name identifies
    (`viability.channel_note` non-empty): ``group``, ``stack``, ``role`` and ``note``
    each. A primary one is in the means and tests; an aux one is not."""
    return [
        {"group": r["group"], "stack": r["stack"], "role": r["role"], "note": r["channel_note"]}
        for r in rows
        if r["channel_note"]
    ]


def channel_guesses(jobs: list[tuple[str, dict]], results: list[dict]) -> list[dict]:
    """The stacks of a run whose live or dead channel only a laser line or colour named
    (`viability.imaged_as_only`): ``group``, ``stack``, ``role`` and ``guessed`` (each
    such role and its channel's name) each. Not `channel_flags`: a name did show it."""
    return [
        {
            "group": g,
            "stack": st["label"],
            "role": st.get("role", ROLE_PRIMARY),
            "guessed": r[IMAGED_AS_ONLY],
        }
        for (g, st), r in zip(jobs, results)
        if r[IMAGED_AS_ONLY]
    ]


def print_channel_flags(flags: list[dict]) -> None:
    """Say which stacks' channels may be wrong, and whether they entered the statistics."""
    if not flags:
        return
    print("\n=== Channels to check ===")
    for f in flags:
        kept = "in the means and tests" if f["role"] == ROLE_PRIMARY else "left out (aux)"
        print(f"  WARNING {f['group']} / {f['stack']}: {f['note']} ({kept})")


def _describe(rows: list[dict], group: str, metrics: list[str]) -> dict:
    """`stats.describe` of each metric over one group's stacks (arrays over ``metrics``)."""
    vals = np.array([[r[mk] for mk in metrics] for r in rows if r["group"] == group], float)
    return stats.describe(vals, axis=0)


def print_summary(rows: list[dict], groups: list[str], tests: list[dict]) -> None:
    print("\n=== Group means (mean +/- SEM) ===")
    key_metrics = [
        "live_cov_frac",
        "dead_cov_frac",
        "viability_area",
        "viability_count_consensus",
        "live_density_permm2",
        "overestimate_mip",
    ]
    measured = {r["group"] for r in rows}  # a group of aux stacks only has no mean
    by_group = {g: _describe(rows, g, key_metrics) for g in groups if g in measured}
    for i, mk in enumerate(key_metrics):
        if not any(d["n"][i] for d in by_group.values()):  # a 3D readout of single planes only
            continue
        parts = [
            f"{g}: {d['mean'][i]:.3g}±{d['sem'][i]:.2g} (n={int(d['n'][i])})"
            for g, d in by_group.items()
        ]
        print(f"  {mk:<26} " + "   ".join(parts))
    _print_contrast(rows, groups, tests)


def _print_contrast(rows: list[dict], groups: list[str], tests: list[dict]) -> None:
    """Print the `contrasts` rows (the same rows contrasts.csv holds)."""
    if len(groups) < 2:
        print(f"\n(group contrast skipped: {len(groups)} group(s); it needs at least two)")
        return
    title = "Two-group contrast" if len(groups) == 2 else "Contrasts of every pair of groups"
    main = [c for c in tests if c.get("family") != stats.FAMILY_SECONDARY]
    print(
        f"\n=== {title} (Mann–Whitney U, two-sided; Cliff's delta; BH-FDR q across these tests) ==="
    )
    _print_contrast_rows(rows, main)
    if len(main) < len(tests):
        # the analysis's own secondary measure, as the CSV and the GUI name it, never "switched on"
        apart = "measures" if len({c["metric"] for c in tests[len(main) :]}) > 1 else "measure"
        print(
            f"\n=== Secondary {apart}, tested separately; correction: {tests[-1]['correction']} ==="
        )
        _print_contrast_rows(rows, tests[len(main) :])


def _print_contrast_rows(rows: list[dict], tests: list[dict]) -> None:
    """One line per `contrasts` row: the test, its q and effect, the fold change."""
    for c in tests:
        a, b = by_group(rows, [c["group_a"], c["group_b"]], c["metric"]).values()
        fold = float(np.mean(b) / np.mean(a)) if np.mean(a) else float("nan")
        print(
            f"  {c['metric']:<26} {c['group_a']} vs {c['group_b']}: U={c['U']:.0f}, "
            f"p={stats.stat_text(c['p'], 4, 'g')}, q={stats.stat_text(c['q'], 4, 'g')}, delta={c['cliffs_delta']:+.2f}, "
            f"fold={fold:.2f}x (n={c['n_a']},{c['n_b']})"
        )
