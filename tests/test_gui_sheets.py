"""Sample sheets beside the stacks (file, condition) read like run tables: .csv, .tsv and .xlsx."""

from __future__ import annotations

import builtins

import pytest

pytest.importorskip("fastapi")

from gui_data import served  # noqa: E402

WANT = {
    "columns": ["file", "condition"],
    "rows": [["a.tif", "WT"], ["b.tif", "KO"]],
    "truncated": False,
    "total": 2,
}


@pytest.fixture
def env(tmp_path):
    return served(tmp_path)


def table(c, path, **params):
    return c.get("/api/run/table", params={"path": str(path), **params})


def test_a_tsv_sheet_reads_like_a_csv(env):
    c, root = env["client"], env["root"]
    (root / "sheet.tsv").write_text("file\tcondition\na.tif\tWT\nb.tif\tKO\n", encoding="utf-8")
    assert table(c, root / "sheet.tsv").json() == WANT
    (root / "empty.tsv").write_text("", encoding="utf-8")
    assert table(c, root / "empty.tsv").json() == {
        "columns": [],
        "rows": [],
        "truncated": False,
        "total": 0,
    }


def test_an_xlsx_sheet_reads_its_first_sheet_as_text(env):
    openpyxl = pytest.importorskip("openpyxl")
    c, root = env["client"], env["root"]
    book = openpyxl.Workbook()
    for r in (["file", "condition"], ["a.tif", "WT"], ["b.tif", "KO"], ["c.tif", None]):
        book.active.append(r)
    book.save(root / "sheet.xlsx")
    got = table(c, root / "sheet.xlsx", max_rows=2).json()
    assert got["columns"] == WANT["columns"] and got["rows"] == WANT["rows"]
    assert got["truncated"] and got["total"] == 3
    assert table(c, root / "sheet.xlsx").json()["rows"][2] == ["c.tif", ""]


def test_an_xlsx_without_openpyxl_is_refused_with_what_to_do(env, monkeypatch):
    c, root = env["client"], env["root"]
    (root / "sheet.xlsx").write_bytes(b"PK")
    real_import = builtins.__import__

    def no_openpyxl(name, *args, **kwargs):
        if name == "openpyxl":
            raise ImportError("no openpyxl")
        return real_import(name, *args, **kwargs)

    monkeypatch.setattr(builtins, "__import__", no_openpyxl)
    r = table(c, root / "sheet.xlsx")
    assert r.status_code == 422 and "save the sheet as .csv" in r.json()["detail"]
    assert table(c, root / "notes.pdf").status_code == 400  # a .txt is read as a table


@pytest.mark.parametrize("bom,codec", [(b"\xff\xfe", "utf-16-le"), (b"\xfe\xff", "utf-16-be")])
@pytest.mark.parametrize("sep", [",", "\t"])
def test_a_utf16_sheet_reads_like_a_utf8_one(env, bom, codec, sep):
    # Excel's UTF-16 CSV and "Unicode text" (r15 paper G5 follow-up): read, never refused as binary
    c, root = env["client"], env["root"]
    text = f"file{sep}condition\na.tif{sep}WT\nb.tif{sep}KO\n"
    (root / "sheet.csv").write_bytes(bom + text.encode(codec))
    assert table(c, root / "sheet.csv").json() == WANT
    (root / "corrupt.csv").write_bytes(b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR")
    r = table(c, root / "corrupt.csv")
    assert r.status_code == 422
    assert (
        r.json()["detail"]
        == "cannot read corrupt.csv: corrupt.csv could not be read as a table: it is not text"
    )
