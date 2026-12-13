"""What a `fluorostats stats` run tests (`table_stats`): the table and its row filters,
the group column and its groups, the metrics, the trend order, the options each analysis
needs, and the `Design` that carries them. Imported from `table_stats` too."""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass
from itertools import combinations
from pathlib import Path

import numpy as np
import pandas as pd

from . import stats, stats_omnibus, stats_trend
from .items import split_items
from .table_io import read_table

# Columns that identify a row rather than measure it, so a default metric list leaves
# them out even when they hold numbers (``replicate``).
ID_COLUMNS = ("file", "condition", "replicate", "group", "stack", "role")
# The group column when none is named: the first of these the table has (the batch
# drivers' tables use ``group``, the quant commands' ``per_file.csv`` ``condition``).
# The column a table's groups are taken from when none is named, matched in any case
# ("Condition", "GROUP"): FluoroStats' own tables' names, then the same word in other
# languages a lab's sheet is written in. A table with none of them is asked (--group).
GROUP_COLUMNS = (
    "group", "condition",
    "gruppe", "bedingung", "groupe", "grupo", "condición", "condicion", "gruppo",
    "condizione", "groep", "conditie", "grupa", "warunek",
    "グループ", "条件", "群", "组", "組", "그룹", "조건",
)  # fmt: skip


def load_table(path: Path, where: Sequence[str] = ()) -> pd.DataFrame:
    """The CSV at ``path``, keeping only the rows that match every ``where`` filter
    (``"COLUMN=VALUE"``, compared as text, e.g. ``"role=primary"``; ``"COLUMN!=VALUE"``
    keeps the rows that differ). ValueError for a malformed filter, an unknown column or
    no row left."""
    df = read_table(path)
    for spec in where:
        df = df[_filter_mask(df, spec, "--where", "COLUMN=VALUE, e.g. role=primary")]
    if df.empty:
        matching = f" matching --where {', '.join(where)}" if where else ""
        raise ValueError(f"{path}: no rows to analyse{matching}")
    return df


def _filter_mask(df: pd.DataFrame, spec: str, option: str, form: str) -> pd.Series:
    """The rows ``spec`` (``"COLUMN=VALUE"`` or ``"COLUMN!=VALUE"``) keeps, as text."""
    col, sep, value = spec.partition("=")
    if not sep:
        raise ValueError(f"{option} {spec!r}: write it as {form}")
    differs = col.endswith("!")
    col = col.removesuffix("!")
    _require_columns(df, [col], option)
    return (df[col].astype(str) == value) != differs


def measure_where(df: pd.DataFrame, specs: Sequence[str]) -> pd.DataFrame:
    """``df`` with each ``"METRIC:COLUMN=VALUE"`` filter applied to METRIC alone: its
    value is blanked on the rows the filter rejects, so its tests leave them out while
    every other measure keeps them (e.g. ``lambda_um:lambda_fit_ok=1``). ValueError for
    a malformed filter or an unknown column."""
    form = "METRIC:COLUMN=VALUE, e.g. lambda_um:lambda_fit_ok=1"
    for spec in specs:
        metric, sep, rest = spec.partition(":")
        if not sep or "=" not in rest:
            raise ValueError(f"--measure-where {spec!r}: write it as {form}")
        _require_columns(df, [metric], "--measure-where")
        keep = _filter_mask(df, rest, "--measure-where", form)
        df = df.assign(**{metric: df[metric].where(keep)})
    return df


def resolve_group(df: pd.DataFrame, group: str | None) -> str:
    """``group``, checked to be a column; when None, the table's column named like the
    first of :data:`GROUP_COLUMNS` it has, in any case."""
    if group is not None:
        _require_columns(df, [group], "--group")
        return group
    by_name = {str(c).strip().casefold(): str(c) for c in df.columns}
    for col in GROUP_COLUMNS:
        if col.casefold() in by_name:
            return by_name[col.casefold()]
    raise ValueError(
        "no column says which group each row is in; name it with --group "
        f"(columns: {', '.join(map(str, df.columns))})"
    )


def split_groups(df: pd.DataFrame, group_col: str) -> tuple[pd.DataFrame, list[str], int]:
    """``(rows with a group label, the labels as text in order of first appearance,
    the number of rows left out for having none)``. ValueError with fewer than two
    groups."""
    labelled = df[df[group_col].notna()]
    labelled = labelled.assign(**{group_col: labelled[group_col].astype(str)})
    groups = list(pd.unique(labelled[group_col]))
    if len(groups) < 2:
        raise ValueError(
            f"group column {group_col!r} has {len(groups)} group(s) "
            f"({', '.join(groups) or 'none'}); a comparison needs at least 2. "
            "Name another column with --group."
        )
    return labelled, groups, len(df) - len(labelled)


def resolve_metrics(df: pd.DataFrame, metrics: Sequence[str], exclude: Sequence[str]) -> list[str]:
    """``metrics``, checked to be numeric columns; when empty, every numeric column but
    :data:`ID_COLUMNS` and ``exclude`` (the group, strata and factor columns) that holds
    a value (an empty text or bookkeeping column reads as an all-NaN number column, and
    is no measure). True/False columns are not metrics. ValueError naming the numeric
    columns otherwise."""
    numeric = [
        c
        for c in df.columns
        if pd.api.types.is_numeric_dtype(df[c]) and not pd.api.types.is_bool_dtype(df[c])
    ]
    if not metrics:
        found = [
            c
            for c in numeric
            if c not in ID_COLUMNS and c not in exclude and bool(df[c].notna().any())
        ]
        if not found:
            raise ValueError("the table has no numeric metric column to test")
        return found
    _require_columns(df, metrics, "--metric")
    if bad := [m for m in metrics if m not in numeric]:
        raise ValueError(
            f"--metric {', '.join(bad)}: not numeric; numeric columns: {', '.join(numeric)}"
        )
    return list(metrics)


def _require_columns(df: pd.DataFrame, cols: Sequence[str], option: str) -> None:
    """ValueError naming ``option`` and the table's columns unless all ``cols`` exist."""
    if missing := [c for c in cols if c not in df.columns]:
        raise ValueError(
            f"{option} {', '.join(missing)}: no such column; the table has "
            f"{', '.join(map(str, df.columns))}"
        )


@dataclass(frozen=True)
class Design:
    """What one `fluorostats stats` run tests: the rows (``df``), the group column and
    its groups (in order), the metrics, and the options some analyses need."""

    df: pd.DataFrame
    group: str
    groups: list[str]
    metrics: list[str]
    strata: tuple[str, ...] = ()
    factor: str | None = None
    n_boot: int = 5000
    seed: int = 0
    order: tuple[str, ...] = ()
    secondary: tuple[str, ...] = ()

    @property
    def apart(self) -> list[str]:
        """The ``secondary`` measures among the metrics: corrected in a family of their own."""
        return [m for m in self.metrics if m in self.secondary]

    def family_columns(self) -> list[str]:
        """``["family"]`` when some measures are corrected apart, else none."""
        return ["family"] if self.apart else []

    def values(self, group: str, metric: str) -> np.ndarray:
        """``metric``'s non-NaN values in ``group``."""
        return self.df.loc[self.df[self.group] == group, metric].dropna().to_numpy(float)

    def pairs(self) -> list[tuple[str, str]]:
        """Every pair of groups, in order of first appearance."""
        return list(combinations(self.groups, 2))

    def twins(self) -> dict[str, str]:
        """Each metric with the very values of one before it in every row of the groups
        (`stats.twins`, the main metrics first), with that one: the same test, so every
        analysis tests it once (r15 correctness N4)."""
        labelled = self.df[self.df[self.group].isin(self.groups)]
        main = [m for m in self.metrics if m not in self.apart]
        return stats.twins({m: labelled[m] for m in [*main, *self.apart]})


def resolve_order(
    order: str | None, analyses: Sequence[str], groups: Sequence[str], emptied: Sequence[str] = ()
) -> list[str]:
    """``order`` (comma-separated groups, e.g. ``"4h,12h,24h"``; a name holding a comma
    quoted, `items.split_items`) as a list, checked against ``groups``, without the
    ``emptied`` groups (a row filter left them no row); [] when it is not given.
    ValueError when trend has no order, an order is given without trend, or it names an
    unknown or repeated group or fewer than `stats_trend.MIN_GROUPS` groups."""
    names = [g for g in split_items(order) if g not in emptied]
    if "trend" in analyses and not names:
        raise ValueError("--analysis trend needs --order, the groups in order, e.g. 4h,12h,24h")
    if names and "trend" not in analyses:
        raise ValueError("--order is used only by --analysis trend")
    if unknown := [g for g in names if g not in groups]:
        raise ValueError(
            f"--order {', '.join(unknown)}: no such group; groups: {', '.join(groups)}"
        )
    if len(set(names)) != len(names):
        raise ValueError("--order names a group twice")
    if names and len(names) < stats_trend.MIN_GROUPS:
        raise ValueError(f"--order needs at least {stats_trend.MIN_GROUPS} groups")
    return names


def check_options(
    df: pd.DataFrame,
    analyses: Sequence[str],
    strata: Sequence[str],
    factor: str | None,
    n_groups: int | None = None,
    group: str | None = None,
) -> None:
    """ValueError unless each analysis has the columns (and omnibus the ``n_groups``)
    it needs and no column option is given that no chosen analysis uses; a stratum or
    second factor is never the ``group`` column itself."""
    few = n_groups is not None and n_groups < stats_omnibus.MIN_GROUPS
    if "omnibus" in analyses and few:
        raise ValueError(
            f"--analysis omnibus needs {stats_omnibus.MIN_GROUPS} or more groups; "
            "with two, the pairs test is the whole comparison"
        )
    if "stratified" in analyses and not strata:
        raise ValueError("--analysis stratified needs --stratum COLUMN (one or more)")
    if strata and "stratified" not in analyses:
        raise ValueError("--stratum is used only by --analysis stratified")
    if "srh" in analyses and factor is None:
        raise ValueError("--analysis srh needs --factor COLUMN (the second factor)")
    if factor is not None and "srh" not in analyses:
        raise ValueError("--factor is used only by --analysis srh")
    if group is not None and factor == group:
        raise ValueError(
            f"--factor {factor}: the second factor must be another column than the groups"
        )
    if group is not None and group in strata:
        raise ValueError(f"--stratum {group}: a stratum must be another column than the groups")
    _require_columns(df, list(strata), "--stratum")
    _require_columns(df, [factor] if factor else [], "--factor")


__all__ = [
    "ID_COLUMNS",
    "GROUP_COLUMNS",
    "load_table",
    "measure_where",
    "resolve_group",
    "split_groups",
    "resolve_metrics",
    "Design",
    "resolve_order",
    "check_options",
]
