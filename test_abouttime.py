"""Tests for abouttime.py. Run: python3 test_abouttime.py"""
import datetime
import http.client
import http.server
import io
import json
import os
import tempfile
import threading
import xml.dom.minidom
import zipfile

TMP = tempfile.TemporaryDirectory()
os.environ["ABOUTTIME_DATA_DIR"] = TMP.name  # before the import, so a test never reads the real data

import abouttime as a
import server

DOC = {
    "clients": [
        {"id": "a", "name": "Acme", "rate": 50, "sheet": {"company": "Acme & Sons", "text": "Consulting"}},
        {"id": "p", "name": "Chess engine", "personal": True, "rate": None},
    ],
    "entries": [
        {"clientId": "a", "date": "2026-11-03", "hours": 1.1, "note": "=1+1 <b>"},
        {"clientId": "a", "date": "2026-11-02", "hours": 7.333333333, "note": " Spec\nreview "},
        {"clientId": "a", "date": "2026-11-02", "hours": 0.666666667, "note": "Spec review"},
        {"clientId": "a", "date": "2026-11-02", "hours": 2, "billable": False, "note": "free"},
        {"clientId": "p", "date": "2026-11-02", "hours": 3, "note": "opening book"},  # no billable flag: still never billed
        {"clientId": "leave", "date": "2026-11-04", "hours": 0, "leaveType": "vacation"},
        {"clientId": "a", "date": "2026-12-01", "hours": 8},
    ],
    "settings": {"hoursPerDay": 8, "person": "Jana Nová"},
}
acme, chess = DOC["clients"]

assert [(d["date"][-2:], d["type"], d["hours"], d["note"]) for d in a.days(DOC, "2026-11")] == [
    ("02", "billable", 8, "Spec review"), ("02", "unbilled", 2, "free"), ("02", "personal", 3, "opening book"),
    ("03", "billable", 1.1, "=1+1 <b>"), ("04", "leave", 0, "")]
assert a.summary(DOC, "2026-11", [acme])[0] == {
    "client": "Acme", "type": "billable", "days": 2, "hours": 9.1, "man_days": 1.1375, "rate": 50, "amount": 455.0}
assert [r["amount"] for r in a.summary(DOC, "2026-11", [chess])] == [None]

rows = a.sheet_rows(DOC, acme, "2026-11")
assert len(rows) == 30
assert rows[0] == (datetime.date(2026, 11, 1), "-", None)  # Sunday
assert rows[1][1:] == ("Spec review", 8) and rows[3][1:] == ("-", 0)
assert a.sheet_rows(DOC, {**acme, "sheet": {"notes": False, "text": "Consulting"}}, "2026-11")[1][1] == "Consulting"
assert a.sheet_rows(DOC, acme, "2026-12")[0][1] == "Consulting"  # a day without a note
assert sum(h or 0 for _, _, h in a.sheet_rows(DOC, chess, "2026-11")) == 3

with zipfile.ZipFile(io.BytesIO(a.timesheet(DOC, acme, "2026-11"))) as z:
    for name in z.namelist():
        xml.dom.minidom.parseString(z.read(name))
    sheet = z.read("xl/worksheets/sheet1.xml").decode()
assert "defaultRowHeight" in sheet  # Quick Look shows a blank page without it
assert "Acme &amp; Sons" in sheet and "=1+1 &lt;b&gt;" in sheet
assert "<f>SUM(E8:E37)</f><v>9.1</v>" in sheet and "<f>E38/8</f>" in sheet
assert a.sheet_name(DOC, {"name": "A/B"}, "2026-11") == "Timesheet - Jana Nová - 2026-11 - A-B.xlsx"

for bad in (lambda: a.find_client(DOC, "Acmee"), lambda: a.days(DOC, "2026-13"), lambda: a.days(DOC, None)):
    try:
        bad()
    except ValueError:
        continue
    raise AssertionError("bad input was accepted")

# Half cents round up, as on an invoice. In floats, 1.25 * 33.3 is 41.62499999999999.
assert a.amount(1.25, 33.3) == 41.63 and a.amount(0.25, 10.02) == 2.51

# The download over HTTP
with open(a.DATA, "w", encoding="utf-8") as f:
    json.dump(DOC, f)
srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), server.Handler)
server.ALLOWED_HOSTS = {f"127.0.0.1:{srv.server_port}"}
threading.Thread(target=srv.serve_forever, daemon=True).start()


def get(path, headers={}):
    c = http.client.HTTPConnection("127.0.0.1", srv.server_port)
    c.request("GET", path, headers=headers)
    r = c.getresponse()
    return r.status, r.getheader("Content-Disposition"), r.read()


status, name, body = get("/api/timesheet?month=2026-11&client=a")
assert status == 200 and name.endswith("Jana%20Nov%C3%A1%20-%202026-11%20-%20Acme.xlsx")
assert zipfile.ZipFile(io.BytesIO(body)).read("xl/worksheets/sheet1.xml").decode() == sheet
assert get("/api/timesheet?month=2026-11&client=nobody")[0] == 400
assert get("/api/timesheet?client=a")[0] == 400
assert get("/api/timesheet?month=2026-11&client=a", {"Host": "evil.example"})[0] == 403

print("ok")
