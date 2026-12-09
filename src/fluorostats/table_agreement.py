"""Agreement between two methods on any results table (`fluorostats agreement`).

The table has one row per measured sample with two numeric columns, the same
quantity by two methods (e.g. a count by fluorostats and by hand). Every statistic
is the library's (`agreement.agreement_intervals`, `agreement.agreement_report`);
this module picks the rows, optionally splits them by a column, and lays the results
out as tidy tables: one row of statistics per subset (``agreement.csv``) and one row
per sample of the Bland-Altman coordinates (``agreement_points.csv``).

The difference is always ``a - b``, so a positive bias means method a reads higher.
"""

from __future__ import annotations

import pandas as pd

from . import agreement

CI = 0.95  # every interval is a central 95% interval
ALL = "all rows"  # the subset name of every row together

COLUMNS = (
    "subset method_a method_b n bias bias_ci_low bias_ci_high sd_diff "
    "loa_lower loa_lower_ci_low loa_lower_ci_high loa_upper loa_upper_ci_low "
    "loa_upper_ci_high ccc ccc_ci_low ccc_ci_high icc icc_ci_low icc_ci_high "
    "pearson spearman ci"
).split()


def subsets(df: pd.DataFrame, by: str | None) -> list[tuple[str, pd.DataFrame]]:
    """``[(name, rows)]``: every row together, then, with ``by``, the rows of each of
    its values in order of first appearance (rows without one are in the first only)."""
    out = [(ALL, df)]
    if by is not None:
        labelled = df[df[by].notna()]
        out += [(str(v), labelled[labelled[by] == v]) for v in pd.unique(labelled[by])]
    return out


def agreement_tables(
    df: pd.DataFrame, a: str, b: str, by: str | None = None
) -> tuple[pd.DataFrame, pd.DataFrame]:
    """``(agreement.csv, agreement_points.csv)`` of columns ``a`` and ``b`` of
    ``df``: the statistics of each subset (`subsets`), and every sample with both
    values as its Bland-Altman mean and difference (with its subset under ``by``)."""
    rows = []
    for name, sub in subsets(df, by):
        stats = agreement.agreement_intervals(sub[a], sub[b], CI)
        rep = agreement.agreement_report(sub[a], sub[b])
        row = {"subset": name, "method_a": a, "method_b": b, **stats}
        rows.append({**row, "pearson": rep["pearson"], "spearman": rep["spearman"], "ci": CI})
    paired = df[df[a].notna() & df[b].notna()]
    points = pd.DataFrame(
        {
            "subset": paired[by].astype(str) if by else ALL,
            "a": paired[a].astype(float),
            "b": paired[b].astype(float),
            "mean": (paired[a] + paired[b]) / 2,
            "difference": paired[a] - paired[b],
        }
    )
    return pd.DataFrame(rows)[COLUMNS], points.reset_index(drop=True)


def summary_line(row: dict) -> str:
    """One printed line for a row of agreement.csv."""
    nums = [f"{k}={row[k]:.4g}" for k in ("bias", "loa_lower", "loa_upper", "ccc", "icc")]
    return f"{row['method_a']} vs {row['method_b']}, n={row['n']}: {', '.join(nums)}"


__all__ = ["ALL", "CI", "COLUMNS", "agreement_tables", "subsets", "summary_line"]
