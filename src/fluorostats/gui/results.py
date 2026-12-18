"""A finished run read back: its record and files, the whole folder as one .zip, any of
its tables (or a sample sheet beside the stacks) and any file as it is."""

from __future__ import annotations

import csv
import io
import os
import re
import struct
import tempfile
import time
import unicodedata
import zipfile
from pathlib import Path, PurePath
from typing import Any
from urllib.parse import quote

from fastapi import APIRouter, HTTPException, Query, Request
from fastapi.responses import FileResponse, Response, StreamingResponse
from PIL import Image
from pydantic import BaseModel

from ..report import RUN_RECORD, read_record  # what makes a folder a run
from ..table_io import clean_header, number, read_rows
from .catalog import catalog
from .jobs import (
    Job,
)
from .refusals import RefusalRoute
from .security import confine, within

router = APIRouter(prefix="/api", tags=["analyses"], route_class=RefusalRoute)


_KINDS = {
    ".csv": "table",
    ".tsv": "table",
    ".png": "image",
    ".jpg": "image",
    ".pdf": "pdf",
    ".svg": "vector",
    ".obj": "mesh",
    ".stl": "mesh",
    ".json": "record",
    ".txt": "text",
}


class RunFile(BaseModel):
    name: str
    path: str
    kind: str
    size: int


class Run(BaseModel):
    path: str
    tool: str | None
    config: dict[str, Any] | None
    files: list[RunFile]
    truncated: bool = False  # more files, or deeper folders, than are listed
    warning: str | None = None  # run_config.json could not be read
    # the record names no analysis (written before records did): ``tool`` was read from its tables
    tool_inferred: bool = False


# A quant run's per-file table, by the measure only that analysis writes (an older record names no tool).
_QUANT_BY_COLUMN = {"volume_fraction": "quant3d", "area_fraction": "quant2d"}


def inferred_tool(folder: Path) -> str | None:
    """The analysis that wrote a run folder whose record does not name it: the one whose
    per-sample table is there (`Analysis.outputs`), the 3D and 2D quant analyses (both
    per_file.csv) told apart by the measure in its header; None when no table says."""
    found = [a.id for a in catalog() if (folder / a.outputs.get("per_sample", "\0")).is_file()]
    if len(found) == 1:
        return found[0]
    try:
        with (folder / "per_file.csv").open(encoding="utf-8", newline="") as f:
            header = next(csv.reader(f), [])
    except (OSError, UnicodeDecodeError):
        return None
    tools = {_QUANT_BY_COLUMN[c] for c in header if c in _QUANT_BY_COLUMN}
    return tools.pop() if len(tools) == 1 else None


RUN_MAX_DEPTH = 3  # sub-folder levels listed below a run folder
RUN_MAX_FILES = 2000


def run_files(folder: Path) -> tuple[list[RunFile], bool]:
    """A run folder's visible files, in path order, at most `RUN_MAX_DEPTH` folders
    down and `RUN_MAX_FILES` in all; and whether any were left out."""
    files: list[RunFile] = []
    truncated = False
    for here, dirs, names in os.walk(folder):
        rel = Path(here).relative_to(folder)
        # a sub-folder holding its own record is another run (a side run written inside
        # this one): never part of this run's files
        dirs[:] = sorted(
            d for d in dirs if not d.startswith(".") and not (Path(here) / d / RUN_RECORD).is_file()
        )
        if dirs and len(rel.parts) >= RUN_MAX_DEPTH:
            truncated, dirs[:] = True, []
        for name in sorted(n for n in names if not n.startswith(".")):
            f = Path(here) / name
            try:
                size = f.stat().st_size
            except OSError:  # e.g. a dangling link
                continue
            if len(files) >= RUN_MAX_FILES:
                return files, True
            kind = _KINDS.get(f.suffix.lower(), "other")
            files.append(RunFile(name=str(rel / name), path=str(f), kind=kind, size=size))
    return files, truncated


@router.get("/run", response_model=Run)
def get_run(request: Request, path: str) -> Run:
    """A finished run: its ``run_config.json`` and files. 404 for a folder that is not
    a run; a record that cannot be read gives ``config: null`` and a ``warning``. A
    folder with no record whose tables say which analysis wrote them (`inferred_tool`:
    results from before runs kept one) opens from those tables, its settings unknown."""
    folder = confine(path, request.app.state.settings.readable)
    record = folder / RUN_RECORD
    if not record.is_file():
        return _unrecorded_run(folder)
    config, warning = None, None
    try:
        config = read_record(folder)
    except ValueError as e:
        warning = str(e)
    files, truncated = run_files(folder)
    tool = (config or {}).get("tool")
    inferred = config is not None and not tool and (tool := inferred_tool(folder)) is not None
    return Run(
        path=str(folder),
        tool=tool,
        # every view reads the analysis from the record: an inferred one is put there (the file stays as it is)
        config={**config, "tool": tool} if inferred and config is not None else config,
        files=files,
        truncated=truncated,
        warning=warning,
        tool_inferred=inferred,
    )


def _unrecorded_run(folder: Path) -> Run:
    """A results folder without its record, read from its tables; 404 when they do not
    say which analysis wrote them."""
    tool = inferred_tool(folder)
    if tool is None:
        raise HTTPException(404, f"{folder} is not a run folder (no {RUN_RECORD})")
    files, truncated = run_files(folder)
    warning = (
        f"This folder has no {RUN_RECORD}: its analysis was read from its tables, and the "
        "settings and version that made them are unknown."
    )
    return Run(
        path=str(folder),
        tool=tool,
        config={"tool": tool},
        files=files,
        truncated=truncated,
        warning=warning,
        tool_inferred=True,
    )


@router.get("/run/zip")
def get_run_zip(request: Request, path: str, name: str = "") -> StreamingResponse:
    """Every file a run folder lists (`run_files`), as one .zip download named ``name``
    (the file name the interface's save sheet proposes) or else after the run
    (`zip_name`), its files in a folder of that name less ".zip": one name for the file and
    its folder, never the "output" every run in the app's runs folder is kept in."""
    folder = confine(path, request.app.state.settings.readable)
    if not (folder / RUN_RECORD).is_file() and inferred_tool(folder) is None:
        raise HTTPException(404, f"{folder} is not a run folder (no {RUN_RECORD})")
    files, _ = run_files(folder)
    name = _UNSAFE.sub("-", name.removesuffix(".zip").strip())
    if not name.strip("."):
        name = zip_name(folder, request.app.state.jobs.list())
    spool = tempfile.SpooledTemporaryFile(max_size=64 * 2**20)
    with zipfile.ZipFile(spool, "w", zipfile.ZIP_DEFLATED) as archive:
        for f in files:
            # what /raw refuses (a link out of the readable folders) is never zipped either
            if within(Path(os.path.realpath(f.path)), request.app.state.settings.readable):
                archive.write(f.path, arcname=str(Path(name) / f.name))
    spool.seek(0)

    def chunks():
        with spool:
            while block := spool.read(2**20):
                yield block

    headers = {"Content-Disposition": attachment(f"{name}.zip")}
    return StreamingResponse(chunks(), media_type="application/zip", headers=headers)


# characters no file system takes in a name; ": " reads as " - " in a file name
_UNSAFE = re.compile(r'[\\/:*?"<>|\x00-\x1f]')


def zip_name(folder: Path, jobs: list[Job]) -> str:
    """A run's .zip name: the job's own name and the day it ran ("Compare groups - Per
    stack 2026-12-09"), or the folder's name for a run no job here wrote."""
    job = next((j for j in jobs if Path(j.output_dir) == folder), None)
    if job is None:
        return folder.name
    day = time.strftime("%Y-%m-%d", time.localtime(job.created))
    label = _UNSAFE.sub("-", job.label.strip().replace(": ", " - ").replace(" / ", " - "))
    return f"{label} {day}"


def attachment(filename: str) -> str:
    """A Content-Disposition naming a download: plain for an ASCII name, else an ASCII
    stand-in and the real name (RFC 6266), which every browser and webview prefers."""
    plain = filename.replace("–", "-").replace("—", "-")
    ascii_ = unicodedata.normalize("NFKD", plain).encode("ascii", "ignore").decode("ascii")
    head = f'attachment; filename="{ascii_}"'
    return head if ascii_ == filename else f"{head}; filename*=UTF-8''{quote(filename)}"


class Table(BaseModel):
    columns: list[str]
    rows: list[list[Any]]
    truncated: bool
    total: int  # data rows in the file, of which ``rows`` are the first


# Columns that name things (a condition, a stack, a file) are text exactly as written,
# even when every value reads as a number: "1e-3", "007" and "1.50" are names, not 0.001,
# 7 and 1.5. Measures (every other column) are numbers.
_LABEL_COLUMNS = re.compile(
    r"(condition|group|stack|file|filename|sample|label|name|path|role|note|channel_used"
    r"|(condition|group|stack|sample)_[ab]|.*_(name|label|file|path|note))",
    re.IGNORECASE,
)


def _numeric(rows: list[list[str]], i: int, decimal: str) -> bool:
    """Whether column ``i`` is a measure: every filled cell of it, in every row, a number
    (`table_io.number`), as `table_io.read_table` decides; a column holding any other
    text is names, its numeric-looking cells ("007") kept as written."""
    filled = [r[i] for r in rows if i < len(r) and r[i].strip()]
    return all(number(v, decimal) is not None for v in filled)


def _cell(v: str, decimal: str = ".") -> Any:
    f = number(v, decimal)  # as the table commands read it (`table_io.number`)
    if f is None:
        return v
    return f if f == f else None  # NaN -> None


@router.get("/run/table", response_model=Table)
def get_table(request: Request, path: str, max_rows: int = Query(5000, ge=0)) -> Table:
    """A table's first ``max_rows`` rows (0: every row, which charts draw), and how many
    it holds: a run's, or one written elsewhere (a sample sheet beside the stacks), however
    its values are separated and its decimals written (`table_io`), its columns named as
    the table commands name them; an .xlsx's first sheet when openpyxl is installed."""
    p = confine(path, request.app.state.settings.readable)
    if p.suffix.lower() not in TABLE_SUFFIXES:
        raise HTTPException(400, "only .csv, .tsv, .txt and .xlsx tables can be read")
    if not p.is_file():
        raise HTTPException(404, f"{p} is not a file")
    try:
        return _read_table(p, max_rows)
    except (OSError, ValueError, csv.Error, ImportError) as e:  # UnicodeDecodeError is a ValueError
        raise HTTPException(422, f"cannot read {p.name}: {e}") from e


# The table files the GUI reads: runs write .csv; a sample sheet may be any of these.
TABLE_SUFFIXES = (".csv", ".tsv", ".txt", ".xlsx")


def _xlsx_rows(p: Path) -> list[list[str]]:
    """The first sheet of an .xlsx as text cells (empty cells ""); ImportError without openpyxl."""
    try:
        import openpyxl
    except ImportError as e:
        raise ImportError("reading .xlsx needs openpyxl; save the sheet as .csv") from e
    book = openpyxl.load_workbook(p, read_only=True, data_only=True)
    try:
        return [
            ["" if v is None else str(v) for v in r]
            for r in book.worksheets[0].iter_rows(values_only=True)
        ]
    finally:
        book.close()


def _read_table(p: Path, max_rows: int) -> Table:
    decimal = "."
    if p.suffix.lower() == ".xlsx":
        lines = _xlsx_rows(p)
        columns, raw = (clean_header(lines[0]), lines[1:]) if lines else ([], [])
    else:
        columns, raw, fmt = read_rows(p)
        decimal = fmt.decimal
    shown = raw if not max_rows else raw[:max_rows]
    text = [
        bool(_LABEL_COLUMNS.fullmatch(c.strip())) or not _numeric(raw, i, decimal)
        for i, c in enumerate(columns)
    ]
    rows = [
        [v if i < len(text) and text[i] else _cell(v, decimal) for i, v in enumerate(r)]
        for r in shown
    ]
    return Table(columns=columns, rows=rows, truncated=len(rows) < len(raw), total=len(raw))


# The most pixels a small print decodes: a figure larger than this is refused unread (413).
SMALL_PRINT_MAX_PIXELS = 64_000_000


def _small(p: Path, max_dim: int) -> Response:
    """The image at ``p`` shrunk to at most ``max_dim`` on a side, in colour, as a PNG: a
    list's small print of a figure, never the whole file. A file no reader opens has none (204);
    one past `SMALL_PRINT_MAX_PIXELS` is refused before it is decoded (413), and one a decoder
    fails on as corrupt is refused (422), never a server error."""
    try:
        with Image.open(p) as im:  # reads the header only
            if im.width * im.height > SMALL_PRINT_MAX_PIXELS:
                raise HTTPException(413, f"{p.name} is too large for a small print")
            im.draft("RGB", (max_dim, max_dim))  # JPEG: decode at the smallest scale that fits
            im.thumbnail((max_dim, max_dim))
            buf = io.BytesIO()
            im.save(buf, format="PNG")
    except (OSError, Image.DecompressionBombError):  # not an image, or one too large to open
        return Response(status_code=204)
    except (ValueError, SyntaxError, EOFError, struct.error, ZeroDivisionError) as e:
        # exception ERR-2: Pillow's decoders fail on a corrupt file in errors of their own
        raise HTTPException(422, f"{p.name} could not be read as an image: {e}") from e
    return Response(buf.getvalue(), media_type="image/png")


@router.get("/raw")
def get_raw(
    request: Request,
    path: str,
    download: bool = False,
    name: str | None = None,
    max_dim: int | None = Query(None, ge=8, le=1024),
):
    """The file at ``path``; with ``download``, saved as ``name`` (the interface's name for
    it, "<run> — Per stack.csv"), else as the file's own name: a browser takes the
    header's name over the link's (r15 quant walk N-L1). With ``max_dim``, an image shrunk to
    at most that many pixels a side (`_small`): what a list of figures draws."""
    p = confine(path, request.app.state.settings.readable)
    if not p.is_file():
        raise HTTPException(404, f"{p} is not a file")
    if max_dim:
        return _small(p, max_dim)
    saved = PurePath(name).name if name else p.name  # a name, never a path
    return FileResponse(p, filename=saved if download else None)


__all__ = ["inferred_tool", "router", "run_files", "zip_name"]
