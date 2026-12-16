"""Reading a table someone else wrote: any CSV-like text a spreadsheet or a script saves.

A table from outside FluoroStats may use semicolons or tabs between values (a European
spreadsheet's CSV), decimal commas ("1,5"), a byte-order mark, a Windows encoding,
headers with spaces around them, units in brackets ("Area [µm²]"), empty or repeated
column names. `table_format` finds how one is written, `clean_header` gives every
column a usable, unique name (units kept as written), and `read_table` reads it the
same way everywhere: the table commands and the interface's table view see the same
columns. A comma-separated UTF-8 table with a clean header is read exactly as
``pandas.read_csv`` reads it.
"""

from __future__ import annotations

import csv
import re
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import pandas as pd

from . import notes

# Between values, in the order a tie is settled: a CSV's comma first.
SEPARATORS = (",", ";", "\t", "|")
_EXPONENT = r"(?:[eE][+-]?\d+)?"
# A number written with a decimal comma, its thousands perhaps grouped by points ("1.234,5",
# "1,5E-3"); one with a decimal point, its thousands perhaps grouped by commas ("1,234.5").
_COMMA_DECIMAL = re.compile(r"[+-]?(?:\d{1,3}(?:\.\d{3})+|\d+),\d+" + _EXPONENT)
_POINT_DECIMAL = re.compile(r"[+-]?(?:\d{1,3}(?:,\d{3})+|\d*)\.\d+" + _EXPONENT)
# Thousands grouped without decimals: "1.234.567" (decimal comma), "1,234,567" (point).
_POINT_THOUSANDS = re.compile(r"[+-]?\d{1,3}(?:\.\d{3})+" + _EXPONENT)
_COMMA_THOUSANDS = re.compile(r"[+-]?\d{1,3}(?:,\d{3})+" + _EXPONENT)
_SAMPLE_LINES = 50  # the lines the separator is found from; decimals are found from every line
# A column read as text in which at least this share of the cells are numbers: said, not dropped.
MOSTLY_NUMBERS = 0.5


@dataclass(frozen=True)
class TableFormat:
    encoding: str
    sep: str
    decimal: str

    @property
    def plain(self) -> bool:
        """Read as ``pandas.read_csv`` reads it by default."""
        return self.encoding == "utf-8" and self.sep == "," and self.decimal == "."


def _text(path: Path) -> tuple[str, str]:
    """The file's text and its encoding: UTF-16 with its byte-order mark (Excel's
    "Unicode text" and UTF-16 CSV), UTF-8 (a byte-order mark dropped), else the
    Windows code page a spreadsheet saves in, else Latin-1 (which reads any bytes).
    ValueError for a file of binary data (a NUL byte with no UTF-16 byte-order mark,
    or UTF-16 that does not decode), which Latin-1 would read as a table of noise."""
    raw = Path(path).read_bytes()
    binary = ValueError(f"{Path(path).name} could not be read as a table: it is not text")
    if raw.startswith((b"\xff\xfe", b"\xfe\xff")):
        try:
            text = raw.decode("utf-16")  # the mark says which byte comes first, and is dropped
        except UnicodeDecodeError:
            raise binary from None
        if "\x00" in text:
            raise binary
        return text, "utf-16"
    if b"\x00" in raw:
        raise binary
    if raw.startswith(b"\xef\xbb\xbf"):
        return raw[3:].decode("utf-8"), "utf-8-sig"
    for encoding in ("utf-8", "cp1252"):
        try:
            return raw.decode(encoding), encoding
        except UnicodeDecodeError:
            continue
    return raw.decode("latin-1"), "latin-1"


def _separator(lines: list[str]) -> str:
    """The separator the header uses that the next lines use as often (a comma inside
    a decimal comma never decides it): the one with most columns, ties in SEPARATORS order."""
    header, rest = lines[0], lines[1:]

    def fits(sep: str) -> int:
        n = header.count(sep)
        if n == 0 or any(line.count(sep) < n for line in rest if line.strip()):
            return 0
        return n

    counts = [fits(s) for s in SEPARATORS]
    best = max(range(len(SEPARATORS)), key=lambda i: (counts[i], -i))
    return SEPARATORS[best] if counts[best] else ","


def _decimal(rows: list[list[str]], sep: str = ",", name: str = "") -> str:
    """A comma when more of the table's numbers, over every row, are written with a
    decimal comma than with a decimal point (a stray "3.5" among "1,5" decides nothing).
    A grouped whole number ("1.000", "1,000") could be either, so it counts for neither;
    on a tie, a table separated by semicolons or tabs (a European spreadsheet's) has
    decimal commas, any other decimal points. When only grouped whole numbers could
    tell, the separator decides and that is said (`notes.warn`, naming ``name``): a
    "1.500" in a semicolon table is read as 1500, never silently."""
    cells = [c.strip() for r in rows[1:] for c in r]
    grouped = [c for c in cells if _POINT_THOUSANDS.fullmatch(c) or _COMMA_THOUSANDS.fullmatch(c)]
    plain = [c for c in cells if c not in grouped]
    comma = sum(1 for c in plain if _COMMA_DECIMAL.fullmatch(c))
    point = sum(1 for c in plain if _POINT_DECIMAL.fullmatch(c))
    if comma == point:
        mark = "," if sep in (";", "\t") else "."
        if grouped and not comma:
            notes.warn(
                f"{name}: numbers such as {grouped[0]!r} could be read either way; they are "
                f"read with the decimal mark {mark!r}, as a table separated by {sep!r} "
                "usually is. Check the values.",
                RuntimeWarning,
                stacklevel=4,
            )
        return mark
    return "," if comma > point else "."


def number(cell: str, decimal: str = ".") -> float | None:
    """The number a cell holds as people write one, None if it holds none: a decimal
    comma or point (``decimal``, the table's; a stray other one is still read), thousands
    grouped by the other mark, an exponent, a minus sign written U+2212."""
    s = cell.strip().replace("−", "-")
    if decimal == "," and (_COMMA_DECIMAL.fullmatch(s) or _POINT_THOUSANDS.fullmatch(s)):
        s = s.replace(".", "").replace(",", ".")
    elif _COMMA_THOUSANDS.fullmatch(s) or (decimal == "." and _POINT_DECIMAL.fullmatch(s)):
        s = s.replace(",", "")
    try:
        return float(s)
    except ValueError:
        return None


def table_format(path: Path) -> TableFormat:
    """How the table at ``path`` is written (module docstring)."""
    text, encoding = _text(path)
    lines = text.splitlines() or [""]
    sep = _separator(lines[:_SAMPLE_LINES])
    # every line: a table's first decimals may come late; quoted "1,5" in a comma table too
    decimal = _decimal(list(csv.reader(lines, delimiter=sep)), sep, Path(path).name)
    return TableFormat("utf-8" if encoding == "utf-8-sig" else encoding, sep, decimal)


def clean_header(names: list[str]) -> list[str]:
    """Every column a name: spaces around it dropped, an empty one named by its place
    ("column 3"), a repeated one numbered ("Area (2)"); units and other characters
    kept as written."""
    out: list[str] = []
    for i, raw in enumerate(names):
        name = str(raw).strip() or f"column {i + 1}"
        base, n = name, 2
        while name in out:
            name, n = f"{base} ({n})", n + 1
        out.append(name)
    return out


def _header(path: Path, fmt: TableFormat) -> list[str]:
    with open(path, newline="", encoding=_open_encoding(path, fmt)) as f:
        return next(csv.reader(f, delimiter=fmt.sep), [])


def _open_encoding(path: Path, fmt: TableFormat) -> str:
    """The codec to open the file with: UTF-8 with a byte-order mark drops it."""
    return "utf-8-sig" if fmt.encoding == "utf-8" else fmt.encoding


def read_table(path: Path, **kwargs: Any) -> pd.DataFrame:
    """The table at ``path`` as a DataFrame, however it is written (module docstring);
    ``kwargs`` go to ``pandas.read_csv``. ValueError, in words, for an empty file."""
    fmt = table_format(path)
    raw = _header(path, fmt)
    if not raw:  # pandas would say "No columns to parse from file"
        raise ValueError(f"{Path(path).name} is empty: it has no header row and no values")
    names = clean_header(raw)
    if fmt.plain and names == raw:
        return _numbers(pd.read_csv(path, **kwargs), fmt.decimal, path)
    # a comma table's quoted decimal commas cannot be pandas' decimal: they are read below
    decimal = {} if fmt.sep == fmt.decimal else {"decimal": fmt.decimal}
    df = pd.read_csv(
        path,
        sep=fmt.sep,
        encoding=_open_encoding(path, fmt),
        names=names,
        header=0,
        **decimal,
        **kwargs,
    )
    return _numbers(df, fmt.decimal, path)


def _numbers(df: pd.DataFrame, decimal: str, path: Path) -> pd.DataFrame:
    """``df`` with each text column whose every cell is a number as people write one
    (`number`) read as numbers; a text column most of whose cells are numbers is said
    (`notes.warn`, with a cell that is not), so no measure drops out unsaid."""
    out = df
    other = "." if decimal == "," else ","
    for col in df.select_dtypes(include=["object", "string"]).columns:
        cells = df[col].dropna().astype(str)
        values = cells.map(lambda c: number(c, decimal))
        bad = cells[values.isna()]
        if cells.empty:
            continue
        # numbers under either decimal mark: a column written with the other one is said too
        either = cells.map(lambda c: number(c, decimal) is not None or number(c, other) is not None)
        if bad.empty:
            out = out.assign(**{col: pd.to_numeric(values).reindex(df.index)})
        elif either.sum() >= MOSTLY_NUMBERS * len(cells):
            mark = f" with the table's decimal mark {decimal!r}" if either[bad.index].any() else ""
            notes.warn(
                f"{Path(path).name}: column {col!r} is read as text: {len(bad)} of its "
                f"{len(cells)} cells are not numbers{mark} (e.g. {bad.iloc[0]!r}).",
                RuntimeWarning,
                stacklevel=3,
            )
    return out


def read_rows(path: Path) -> tuple[list[str], list[list[str]], TableFormat]:
    """The table's clean column names, its rows as written (text), and its format: what
    the interface shows, column for column as `read_table` reads them."""
    fmt = table_format(path)
    with open(path, newline="", encoding=_open_encoding(path, fmt)) as f:
        reader = csv.reader(f, delimiter=fmt.sep)
        columns = clean_header(next(reader, []))
        return columns, list(reader), fmt
