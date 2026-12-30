#!/usr/bin/env python3
"""About Time on the command line. Reads the data file, never changes it. Works without the server.

  abouttime.py clients                                  every client and personal project
  abouttime.py summary   [--month 2026-11] [--client X] hours, man-days and amount per client
  abouttime.py days      [--month 2026-11] [--client X] hours and notes per day and client
  abouttime.py timesheet --client X [--month 2026-11] [--out FILE.xlsx]

--month is this month by default. --client takes a name or an id, and you can repeat it.
Output is tab-separated with a header. Add --json for JSON. The type of a row is
billable, unbilled, personal or leave.
"""
import argparse
import calendar
import datetime
import decimal
import io
import json
import os
import pwd
import re
import sys
import zipfile
from xml.sax.saxutils import escape

# The home folder of the user account, not $HOME: a tool that calls this may run with a different HOME.
DATA_DIR = os.environ.get("ABOUTTIME_DATA_DIR") or os.path.join(
    pwd.getpwuid(os.getuid()).pw_dir, "Library/Application Support/AboutTime")
DATA = os.path.join(DATA_DIR, "data.json")
EMPTY = {"clients": [], "entries": []}


def load():
    if not os.path.exists(DATA):
        return EMPTY
    with open(DATA, encoding="utf-8") as f:
        return json.load(f)


def number(x):
    """Drops float noise from added minutes. Whole numbers become int."""
    x = round(x, 4)
    return int(x) if x == int(x) else x


def amount(hours, rate):
    """Hours x rate in cents, half away from zero, the same as on an invoice."""
    exact = decimal.Decimal(str(number(hours))) * decimal.Decimal(str(rate))
    return float(exact.quantize(decimal.Decimal("0.01"), decimal.ROUND_HALF_UP))


def check_month(month):
    if not re.fullmatch(r"\d{4}-(0[1-9]|1[0-2])", month or ""):
        raise ValueError(f"month must look like 2026-11, not {month!r}")
    return month


def find_client(doc, key):
    found = [c for c in doc["clients"] if c["id"] == key] or [
        c for c in doc["clients"] if c["name"].casefold() == key.casefold()]
    if len(found) != 1:
        names = ", ".join(c["name"] for c in doc["clients"])
        raise ValueError(f"{len(found)} clients match {key!r}. Clients: {names}")
    return found[0]


def hours_per_day(doc):
    return doc.get("settings", {}).get("hoursPerDay") or 8


def entry_type(entry, client):
    if entry["clientId"] == "leave":
        return "leave"
    if client.get("personal"):
        return "personal"
    # Entries from before the billable flag have none and are billable.
    return "unbilled" if entry.get("billable") is False else "billable"


def grouped(doc, month, clients):
    """{(date, client id, name, type): {hours, notes}} for one month, in date order."""
    check_month(month)
    by_id = {c["id"]: c for c in doc["clients"]}
    ids = {c["id"] for c in clients}
    rows = {}
    for e in sorted(doc["entries"], key=lambda e: e["date"]):
        if not e["date"].startswith(month) or (ids and e["clientId"] not in ids):
            continue
        c = by_id.get(e["clientId"], {})
        kind = entry_type(e, c)
        name = e.get("leaveType") or "other" if kind == "leave" else c.get("name", "Deleted client")
        row = rows.setdefault((e["date"], e["clientId"], name, kind), {"hours": 0, "notes": []})
        row["hours"] += e["hours"]
        note = " ".join((e.get("note") or "").split())
        if note and note not in row["notes"]:
            row["notes"].append(note)
    return rows


def days(doc, month, clients=()):
    """One row per day, client and type. Different notes of the same row are joined with '; '."""
    return [
        {"date": date, "client": name, "type": kind, "hours": number(r["hours"]), "note": "; ".join(r["notes"])}
        for (date, _, name, kind), r in grouped(doc, month, clients).items()
    ]


def summary(doc, month, clients=()):
    """One row per client and type. Only billable rows have a rate and an amount."""
    rates = {c["id"]: c.get("rate") for c in doc["clients"]}
    hours, logged = {}, {}
    for (_, cid, name, kind), r in grouped(doc, month, clients).items():
        key = (cid, name, kind)
        hours[key] = hours.get(key, 0) + r["hours"]
        logged[key] = logged.get(key, 0) + 1
    out = []
    for (cid, name, kind), h in hours.items():
        rate = rates.get(cid) if kind == "billable" else None
        out.append({"client": name, "type": kind, "days": logged[cid, name, kind], "hours": number(h),
                    "man_days": number(h / hours_per_day(doc)), "rate": rate, "amount": amount(h, rate) if rate else None})
    return out


# ---- timesheet ----

def sheet_rows(doc, client, month):
    """(date, description, hours) for each day of the month. A free weekday is '-' with 0, a free weekend day has no hours."""
    cfg = client.get("sheet") or {}
    wanted = "personal" if client.get("personal") else "billable"
    logged = {d["date"]: d for d in days(doc, month, [client]) if d["type"] == wanted}
    year, mon = map(int, month.split("-"))
    rows = []
    for n in range(1, calendar.monthrange(year, mon)[1] + 1):
        date = datetime.date(year, mon, n)
        d = logged.get(date.isoformat())
        if d and d["hours"]:
            note = d["note"] if cfg.get("notes") is not False else ""
            rows.append((date, note or cfg.get("text") or "", d["hours"]))
        else:
            rows.append((date, "-", None if date.weekday() >= 5 else 0))
    return rows


def sheet_name(doc, client, month):
    person = doc.get("settings", {}).get("person")
    parts = ["Timesheet", person, month, client["name"]]
    return re.sub(r'[\\/:*?"<>|\x00-\x1f]', "-", " - ".join(p for p in parts if p)) + ".xlsx"


CONTENT_TYPES = """<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>"""
RELS = """<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>"""
WORKBOOK = """<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Timesheet" sheetId="1" r:id="rId1"/></sheets></workbook>"""
WORKBOOK_RELS = """<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>"""
# Cell styles, by index in cellXfs.
PLAIN, TITLE, HEAD, DATE, TEXT, HOURS, TOTAL, MONTH, WRAP = range(9)
STYLES = """<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="2"><numFmt numFmtId="164" formatCode="d\\.m\\.yyyy"/><numFmt numFmtId="165" formatCode="mmmm\\ yyyy"/></numFmts><fonts count="3"><font><sz val="11"/><name val="Arial"/></font><font><b/><sz val="11"/><name val="Arial"/></font><font><b/><sz val="14"/><name val="Arial"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFE9ECF1"/></patternFill></fill></fills><borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border><left style="thin"/><right style="thin"/><top style="thin"/><bottom style="thin"/></border></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="9"><xf/><xf fontId="2" applyFont="1"/><xf fontId="1" fillId="2" borderId="1" applyFont="1" applyFill="1" applyBorder="1"/><xf numFmtId="164" borderId="1" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="top"/></xf><xf borderId="1" applyBorder="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf><xf borderId="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="top"/></xf><xf fontId="1" fillId="2" borderId="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center"/></xf><xf numFmtId="165" applyNumberFormat="1" applyAlignment="1"><alignment horizontal="left"/></xf><xf applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>"""


def cell(ref, value, style=PLAIN, formula=None):
    if formula:
        return f'<c r="{ref}" s="{style}"><f>{formula}</f><v>{value}</v></c>'
    if value is None or value == "":
        return f'<c r="{ref}" s="{style}"/>'
    if isinstance(value, datetime.date):
        value = (value - datetime.date(1899, 12, 30)).days
    if isinstance(value, (int, float)):
        return f'<c r="{ref}" s="{style}"><v>{value}</v></c>'
    # XML 1.0 has no control characters. Inline strings are never read as formulas.
    text = escape(re.sub(r"[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]", "", value))
    return f'<c r="{ref}" s="{style}" t="inlineStr"><is><t xml:space="preserve">{text}</t></is></c>'


def timesheet(doc, client, month):
    """The month of one client as the bytes of an .xlsx file."""
    rows = sheet_rows(doc, client, month)
    cfg = client.get("sheet") or {}
    per_day = hours_per_day(doc)
    first, total = 8, 8 + len(rows)
    hours = number(sum(h or 0 for _, _, h in rows))
    lines = {
        2: [cell("B2", cfg.get("company") or client["name"], TITLE)],
        3: [cell("B3", "Full name:"), cell("C3", doc.get("settings", {}).get("person"))],
        4: [cell("B4", "Month:"), cell("C4", rows[0][0], MONTH)],
        5: [cell("B5", f"Work description: {cfg['work']}" if cfg.get("work") else None, WRAP)],
        7: [cell("B7", "Date", HEAD), cell("C7", "Key", HEAD), cell("D7", "Description", HEAD), cell("E7", "Time spent (hours)", TOTAL)],
        total: [cell(f"B{total}", "Total h", HEAD), cell(f"C{total}", None, HEAD), cell(f"D{total}", None, HEAD),
                cell(f"E{total}", hours, TOTAL, f"SUM(E{first}:E{total - 1})")],
        total + 1: [cell(f"B{total + 1}", "Total MD", HEAD), cell(f"C{total + 1}", None, HEAD), cell(f"D{total + 1}", None, HEAD),
                    cell(f"E{total + 1}", number(hours / per_day), TOTAL, f"E{total}/{per_day}")],
    }
    for r, (date, text, h) in enumerate(rows, first):
        lines[r] = [cell(f"B{r}", date, DATE), cell(f"C{r}", None, TEXT), cell(f"D{r}", text, TEXT), cell(f"E{r}", h, HOURS)]
    body = "".join(f'<row r="{r}">{"".join(cells)}</row>' for r, cells in sorted(lines.items()))
    merges = ["B2:E2", "C3:E3", "C4:E4", "B5:E6", f"B{total}:D{total}", f"B{total + 1}:D{total + 1}"]
    sheet = (
        '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
        '<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>'
        # Without a default row height, macOS Quick Look draws every row 0 high: a blank page.
        '<sheetFormatPr defaultRowHeight="15"/><cols><col min="1" max="1" width="3.5" customWidth="1"/>'
        '<col min="2" max="3" width="12" customWidth="1"/><col min="4" max="4" width="48" customWidth="1"/>'
        f'<col min="5" max="5" width="19" customWidth="1"/></cols><sheetData>{body}</sheetData>'
        f'<mergeCells count="{len(merges)}">{"".join(f"<mergeCell ref={chr(34)}{m}{chr(34)}/>" for m in merges)}</mergeCells>'
        '<pageSetup paperSize="9" fitToWidth="1" fitToHeight="1"/></worksheet>'
    )
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
        for name, xml in (("[Content_Types].xml", CONTENT_TYPES), ("_rels/.rels", RELS), ("xl/workbook.xml", WORKBOOK),
                          ("xl/_rels/workbook.xml.rels", WORKBOOK_RELS), ("xl/styles.xml", STYLES), ("xl/worksheets/sheet1.xml", sheet)):
            z.writestr(name, '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' + xml)
    return out.getvalue()


# ---- command line ----

def show(rows, as_json):
    if as_json:
        print(json.dumps(rows, ensure_ascii=False, separators=(",", ":")))
    elif rows:
        print("\t".join(rows[0]))
        for r in rows:
            print("\t".join("" if v is None else str(v) for v in r.values()))
    else:
        print("nothing logged", file=sys.stderr)


def main(argv=None):
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("command", choices=["clients", "summary", "days", "timesheet"])
    p.add_argument("--month", default=datetime.date.today().strftime("%Y-%m"))
    p.add_argument("--client", action="append", default=[])
    p.add_argument("--json", action="store_true")
    p.add_argument("--out")
    a = p.parse_args(argv)
    try:
        if not os.path.exists(DATA):
            raise ValueError(f"no data file at {DATA}")
        doc = load()
        clients = [find_client(doc, c) for c in a.client]
        if a.command == "clients":
            show([{"client": c["name"], "type": "personal" if c.get("personal") else "client", "rate": c.get("rate"),
                   "archived": bool(c.get("archived"))} for c in clients or doc["clients"]], a.json)
        elif a.command == "timesheet":
            if len(clients) != 1:
                raise ValueError("timesheet needs exactly one --client")
            out = a.out or sheet_name(doc, clients[0], check_month(a.month))
            with open(out, "xb") as f:  # never overwrites a timesheet that may have gone out
                f.write(timesheet(doc, clients[0], a.month))
            print(out)
        else:
            show((days if a.command == "days" else summary)(doc, a.month, clients), a.json)
    except (OSError, ValueError) as e:
        print(f"error: {e}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
