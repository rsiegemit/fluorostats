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

# Between values, in the order a tie is settled: a CSV's comma first.
SEPARATORS = (",", ";", "\t", "|")
_COMMA_DECIMAL = re.compile(r"^\s*[+-]?\d+,\d+\s*$")
_POINT_DECIMAL = re.compile(r"^\s*[+-]?\d*\.\d+\s*$")
_SAMPLE_LINES = 50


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
    """The file's text and its encoding: UTF-8 (a byte-order mark dropped), else the
    Windows code page a spreadsheet saves in, else Latin-1 (which reads any bytes)."""
    raw = Path(path).read_bytes()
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


def _decimal(rows: list[list[str]]) -> str:
    """A comma when the table's numbers use decimal commas and none a decimal point."""
    cells = [c for r in rows[1:] for c in r]
    comma = any(_COMMA_DECIMAL.match(c) for c in cells)
    point = any(_POINT_DECIMAL.match(c) for c in cells)
    return "," if comma and not point else "."


def table_format(path: Path) -> TableFormat:
    """How the table at ``path`` is written (module docstring)."""
    text, encoding = _text(path)
    lines = text.splitlines()[:_SAMPLE_LINES] or [""]
    sep = _separator(lines)
    rows = list(csv.reader(lines, delimiter=sep))
    decimal = _decimal(rows) if sep != "," else "."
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
    ``kwargs`` go to ``pandas.read_csv``."""
    fmt = table_format(path)
    raw = _header(path, fmt)
    names = clean_header(raw)
    if fmt.plain and names == raw:
        return pd.read_csv(path, **kwargs)
    return pd.read_csv(
        path,
        sep=fmt.sep,
        decimal=fmt.decimal,
        encoding=_open_encoding(path, fmt),
        names=names,
        header=0,
        **kwargs,
    )


def read_rows(path: Path) -> tuple[list[str], list[list[str]], TableFormat]:
    """The table's clean column names, its rows as written (text), and its format: what
    the interface shows, column for column as `read_table` reads them."""
    fmt = table_format(path)
    with open(path, newline="", encoding=_open_encoding(path, fmt)) as f:
        reader = csv.reader(f, delimiter=fmt.sep)
        columns = clean_header(next(reader, []))
        return columns, list(reader), fmt
