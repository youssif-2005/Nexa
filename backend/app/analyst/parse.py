"""Safe parsing. Values only: formulas are never evaluated (openpyxl data_only=True reads the cached result,
or nothing), macros are never run and macro files are refused, and every size has a cap (zip bombs, huge
sheets, slow files). Any problem raises DataFileError with a reason the owner can read."""

import csv
import io
import time
import zipfile
from dataclasses import dataclass, field

from app.analyst import DataFileError
from app.analyst.values import clean_text
from app.core.config import get_settings

MACRO_NAMES = ("vbaproject.bin", "vbadata.xml", "activex")
MACRO_CONTENT_TYPES = (b"macroenabled", b"vbaproject", b"ms-office.activex")
MACRO_EXTENSIONS = (".xlsm", ".xlsb", ".xltm", ".xlam", ".docm", ".dotm")


@dataclass
class Sheet:
    name: str
    headers: list[str]
    rows: list[list]  # values in the header order (None for empty cells)
    title_rows: int = 0  # rows above the header we skipped


@dataclass
class Document:
    paragraphs: list[str]
    tables: int
    headings: list[str] = field(default_factory=list)

    @property
    def text(self) -> str:
        return "\n".join(self.paragraphs)


class Clock:
    def __init__(self) -> None:
        self.start = time.monotonic()
        self.limit = get_settings().data_parse_timeout_s

    def check(self) -> None:
        if time.monotonic() - self.start > self.limit:
            raise DataFileError("timeout")


def refuse_macro_name(name: str) -> None:
    if name.lower().endswith(MACRO_EXTENSIONS):
        raise DataFileError("macros", "extension")


def check_container(data: bytes) -> None:
    """Zip-level checks before any XML is parsed: macros, entry count, total size, compression ratio."""
    s = get_settings()
    try:
        zf = zipfile.ZipFile(io.BytesIO(data))
        infos = zf.infolist()
    except (zipfile.BadZipFile, OSError, ValueError) as e:
        raise DataFileError("corrupted", "zip") from e
    if len(infos) > s.data_max_zip_entries:
        raise DataFileError("too_big", "entries")
    total = 0
    for info in infos:
        name = info.filename.lower()
        if any(m in name for m in MACRO_NAMES):
            raise DataFileError("macros", name)
        total += info.file_size
        if info.file_size > 1024 * 1024 and info.file_size > s.data_max_zip_ratio * max(info.compress_size, 1):
            raise DataFileError("too_big", "compression ratio")
    if total > s.data_max_uncompressed_mb * 1024 * 1024:
        raise DataFileError("too_big", "uncompressed size")
    try:
        ct = zf.read("[Content_Types].xml").lower()
    except KeyError as e:
        raise DataFileError("corrupted", "no content types") from e
    if any(m in ct for m in MACRO_CONTENT_TYPES):
        raise DataFileError("macros", "content type")


def _pick_header(rows: list[list]) -> int:
    """The first of the first 10 rows with at least 2 filled cells (title rows above it are skipped)."""
    for i, row in enumerate(rows[:10]):
        if sum(1 for v in row if clean_text(v)) >= 2:
            return i
    return 0


def _to_sheet(name: str, raw: list[list]) -> Sheet:
    s = get_settings()
    raw = [r for r in raw if any(clean_text(v) for v in r)]
    if not raw:
        raise DataFileError("empty")
    h = _pick_header(raw)
    width = max(len(r) for r in raw[h:])
    if width > s.data_max_columns:
        raise DataFileError("too_many_columns")
    headers = [clean_text(v) or f"col{i + 1}" for i, v in enumerate(raw[h] + [None] * (width - len(raw[h])))]
    rows = [list(r) + [None] * (width - len(r)) for r in raw[h + 1 :]]
    if not rows:
        raise DataFileError("empty", "header only")
    return Sheet(name=name, headers=headers, rows=rows, title_rows=h)


def parse_xlsx(data: bytes) -> list[Sheet]:
    from openpyxl import load_workbook

    check_container(data)
    s = get_settings()
    clock = Clock()
    try:
        wb = load_workbook(io.BytesIO(data), read_only=True, data_only=True, keep_vba=False, keep_links=False)
    except DataFileError:
        raise
    except Exception as e:  # openpyxl raises many types for broken files
        raise DataFileError("corrupted", type(e).__name__) from e
    try:
        if len(wb.sheetnames) > s.data_max_sheets:
            raise DataFileError("too_many_sheets")
        sheets: list[Sheet] = []
        for ws in wb.worksheets:
            raw: list[list] = []
            for i, row in enumerate(ws.iter_rows(values_only=True)):
                if i % 500 == 0:
                    clock.check()
                if len(raw) > s.data_max_rows + 10:  # header and title rows on top of the cap
                    raise DataFileError("too_many_rows")
                values = list(row)
                while values and values[-1] is None:
                    values.pop()
                if len(values) > s.data_max_columns:
                    raise DataFileError("too_many_columns")
                raw.append(values)
            try:
                sheet = _to_sheet(ws.title, raw)
            except DataFileError as e:
                if e.reason == "empty":
                    continue
                raise
            if len(sheet.rows) > s.data_max_rows:
                raise DataFileError("too_many_rows")
            sheets.append(sheet)
    except DataFileError:
        raise
    except Exception as e:
        raise DataFileError("corrupted", type(e).__name__) from e
    finally:
        wb.close()
    if not sheets:
        raise DataFileError("empty")
    return sheets


def _decode(data: bytes) -> str:
    for enc in ("utf-8-sig", "cp1256"):
        try:
            return data.decode(enc)
        except UnicodeDecodeError:
            continue
    raise DataFileError("corrupted", "encoding")


def parse_csv(data: bytes) -> list[Sheet]:
    s = get_settings()
    clock = Clock()
    text = _decode(data)
    if not text.strip():
        raise DataFileError("empty")
    first = text.lstrip().splitlines()[0]
    delimiter = max((",", ";", "\t"), key=first.count)
    raw: list[list] = []
    try:
        for i, row in enumerate(csv.reader(io.StringIO(text), delimiter=delimiter)):
            if i % 500 == 0:
                clock.check()
            if len(row) > s.data_max_columns:
                raise DataFileError("too_many_columns")
            raw.append([v if v.strip() else None for v in row])
            if len(raw) > s.data_max_rows + 10:
                raise DataFileError("too_many_rows")
    except csv.Error as e:
        raise DataFileError("corrupted", "csv") from e
    sheet = _to_sheet("csv", raw)
    if len(sheet.rows) > s.data_max_rows:
        raise DataFileError("too_many_rows")
    return [sheet]


def parse_docx(data: bytes) -> Document:
    from docx import Document as load_docx

    check_container(data)
    s = get_settings()
    clock = Clock()
    try:
        doc = load_docx(io.BytesIO(data))
    except Exception as e:
        raise DataFileError("corrupted", type(e).__name__) from e
    paragraphs: list[str] = []
    headings: list[str] = []
    chars = 0
    for i, p in enumerate(doc.paragraphs):
        if i % 200 == 0:
            clock.check()
        t = clean_text(p.text)
        if not t:
            continue
        if (p.style is not None and (p.style.name or "").lower().startswith(("heading", "title"))) and len(t) < 120:
            headings.append(t)
        paragraphs.append(t)
        chars += len(t)
        if chars > s.doc_max_chars:
            raise DataFileError("too_big", "text")
    for table in doc.tables:
        clock.check()
        for row in table.rows:
            cells = [clean_text(c.text) for c in row.cells]
            line = " | ".join(c for c in dict.fromkeys(cells) if c)
            if line:
                paragraphs.append(line)
                chars += len(line)
        if chars > s.doc_max_chars:
            raise DataFileError("too_big", "text")
    if not paragraphs:
        raise DataFileError("empty")
    return Document(paragraphs=paragraphs, tables=len(doc.tables), headings=headings)
