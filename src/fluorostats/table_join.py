"""Join a second table onto a results table by sample (`fluorostats join`).

Agreement between two methods needs both methods' values in one table, one row per
sample: e.g. fluorostats's per-sample table and a sheet of manual counts. This module
matches the rows of the two tables on one or more key columns (compared as text,
surrounding spaces ignored, so ``3`` and ``" 3"`` match), and adds the second table's
other columns to the first. Nothing is computed from the values.

- Each row of the first table keeps its place; one without a match is left out and
  counted (`Joined.unmatched`).
- A key that names two rows of the second table is ambiguous: ValueError.
- A column both tables have besides the keys is taken from the second table with the
  second table's file name appended (``count`` from ``manual.csv`` becomes
  ``count_manual``), so neither is lost.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Sequence

import pandas as pd


@dataclass(frozen=True)
class Joined:
    table: pd.DataFrame
    """The rows of the first table that matched, with the second table's columns added."""
    unmatched: int
    """Rows of the first table with no match in the second, left out."""
    renamed: dict[str, str]
    """The second table's columns renamed because the first already has them."""


def _keys(df: pd.DataFrame, on: Sequence[str], which: str) -> pd.DataFrame:
    missing = [c for c in on if c not in df.columns]
    if missing:
        raise ValueError(f"the {which} table has no column {', '.join(missing)}")
    return df[list(on)].astype(str).apply(lambda s: s.str.strip())


def join_tables(first: pd.DataFrame, second: pd.DataFrame, on: Sequence[str], name: str) -> Joined:
    """``first`` with the columns of ``second`` added, row by row, where the ``on``
    columns of both hold the same text; ``name`` (the second table's file stem) tells
    a column both tables have apart. ValueError for an empty ``on``, a key column a
    table lacks, a key repeated in ``second`` or no matching row at all."""
    if not on:
        raise ValueError("name at least one column to match the rows on")
    left, right = _keys(first, on, "first"), _keys(second, on, "second")
    repeated = right[right.duplicated(keep=False)]
    if not repeated.empty:
        example = ", ".join(repeated.iloc[0])
        raise ValueError(f"the second table has more than one row for {example}")
    renamed = {c: f"{c}_{name}" for c in second.columns if c in first.columns and c not in on}
    extra = second.drop(columns=list(on)).rename(columns=renamed)
    index = {tuple(k): i for i, k in enumerate(right.itertuples(index=False))}
    hits = [index.get(tuple(k)) for k in left.itertuples(index=False)]
    keep = [i for i, h in enumerate(hits) if h is not None]
    if not keep:
        raise ValueError(f"no row of the two tables matches on {', '.join(on)}")
    rows = first.iloc[keep].reset_index(drop=True)
    added = extra.iloc[[hits[i] for i in keep]].reset_index(drop=True)
    return Joined(pd.concat([rows, added], axis=1), len(first) - len(keep), renamed)


__all__ = ["Joined", "join_tables"]
