"""Bootstrap power from a pilot results table (`fluorostats power`).

The pilot table has the shape `table_stats` reads (one row per replicate, a group
column, numeric metrics). Each comparison sets a reference group against another
group; for each metric and each planned group size ``n`` the power is
`power.bootstrap_power` (or, with ``fdr``, `power.fdr_power_curve`: BH-FDR across the
metrics within every simulated experiment), all drawn with one ``seed``. Every
power estimate restarts the generator from ``seed`` (see `power`), so computing
them one ``n`` at a time gives the same numbers as one call over all ``n``.
"""

from __future__ import annotations

from collections.abc import Callable, Sequence

import pandas as pd

from . import power, stats

POWER_TEST = "Mann-Whitney U, two-sided, on bootstrap resamples of the pilot groups"


def parse_ns(text: str) -> list[int]:
    """Planned group sizes from ``"4,6,8"``: sorted, without repeats, each at least
    `stats.MIN_N` (a group of one is never tested). ValueError otherwise."""
    try:
        ns = sorted({int(t) for t in text.split(",") if t.strip()})
    except ValueError:
        raise ValueError(
            f"--ns {text!r}: give whole numbers separated by commas, e.g. 4,6,8"
        ) from None
    if not ns or ns[0] < stats.MIN_N:
        raise ValueError(f"--ns {text!r}: every group size must be at least {stats.MIN_N}")
    return ns


def comparisons(groups: list[str], reference: str | None) -> list[tuple[str, str]]:
    """``(reference, other)`` for every other group; with no ``reference`` the table
    must have exactly two groups (the first is the reference)."""
    if reference is None:
        if len(groups) != 2:
            raise ValueError(
                f"the table has {len(groups)} groups ({', '.join(groups)}); name the "
                "--reference group to compare with each of the others"
            )
        return [(groups[0], groups[1])]
    if reference not in groups:
        raise ValueError(f"--reference {reference!r}: not a group; groups: {', '.join(groups)}")
    return [(reference, g) for g in groups if g != reference]


def pilot(df: pd.DataFrame, group_col: str, group: str, metrics: Sequence[str]) -> dict:
    """``{metric: non-NaN values}`` of ``group``; ValueError when a metric has fewer
    than `stats.MIN_N` values there (no spread to resample)."""
    rows = df[df[group_col] == group]
    samples = {m: rows[m].dropna().to_numpy(float) for m in metrics}
    if short := [f"{m} (n={v.size})" for m, v in samples.items() if v.size < stats.MIN_N]:
        raise ValueError(
            f"group {group!r} has fewer than {stats.MIN_N} measured values of "
            f"{', '.join(short)}; a pilot needs at least {stats.MIN_N} per group. "
            "Leave these out with --metric."
        )
    return samples


def power_curves(
    df: pd.DataFrame,
    group_col: str,
    pairs: list[tuple[str, str]],
    metrics: list[str],
    ns: list[int],
    *,
    n_boot: int,
    alpha: float,
    seed: int,
    fdr: bool,
    on_row: Callable[[dict], None] = lambda row: None,
) -> pd.DataFrame:
    """Power per comparison, metric and ``n`` (``n_boot`` simulated experiments
    each); ``on_row`` is called with each row as it is computed. Columns: group_a
    (the reference), group_b, metric, n, power, alpha, correction, n_boot, seed,
    test."""
    correction = (
        f"{stats.BENJAMINI_HOCHBERG} FDR across {len(metrics)} metrics per simulated experiment"
        if fdr
        else "none (alpha per metric)"
    )
    rows = []
    for a, b in pairs:
        sa, sb = pilot(df, group_col, a, metrics), pilot(df, group_col, b, metrics)
        for n in ns:
            for m, pw in _power_at(sa, sb, n, n_boot, alpha, seed, fdr).items():
                row = {"group_a": a, "group_b": b, "metric": m, "n": n, "power": pw}
                row.update(alpha=alpha, correction=correction, n_boot=n_boot, seed=seed)
                rows.append({**row, "test": POWER_TEST})
                on_row(rows[-1])
    return pd.DataFrame(rows)


def _power_at(sa: dict, sb: dict, n: int, n_boot: int, alpha: float, seed: int, fdr: bool) -> dict:
    """``{metric: power}`` at group size ``n``."""
    if fdr:
        curve = power.fdr_power_curve(sa, sb, [n], n_sims=n_boot, alpha=alpha, seed=seed)
        return dict(zip(curve["metric"], curve["power"]))
    return {
        m: power.bootstrap_power(sa[m], sb[m], n, n_sims=n_boot, alpha=alpha, seed=seed) for m in sa
    }


def required_n(
    curve: pd.DataFrame, df: pd.DataFrame, group_col: str, target: float
) -> pd.DataFrame:
    """Per comparison and metric: the pilot sizes, the smallest planned ``n`` whose
    power reaches ``target`` (``n_required``, empty when none does) and its power,
    and the power at the largest planned ``n``."""
    rows = []
    for (a, b, m), sub in curve.groupby(["group_a", "group_b", "metric"], sort=False):
        hit = sub[sub["power"] >= target]
        top = sub.loc[sub["n"].idxmax()]
        rows.append(
            {
                "group_a": a,
                "group_b": b,
                "metric": m,
                "n_pilot_a": int(df.loc[df[group_col] == a, m].notna().sum()),
                "n_pilot_b": int(df.loc[df[group_col] == b, m].notna().sum()),
                "target_power": target,
                "n_required": hit["n"].min() if len(hit) else pd.NA,
                "power_at_n_required": hit["power"].iloc[0] if len(hit) else float("nan"),
                "max_n": int(top["n"]),
                "power_at_max_n": float(top["power"]),
            }
        )
    return pd.DataFrame(rows).astype({"n_required": "Int64"})
