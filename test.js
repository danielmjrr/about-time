import assert from "node:assert/strict";
import { parseDuration as p, fmtHours, monthGrid, weekStart, iso, totals, earnings, durationFromTimes, weekdaysInMonth, weekWorkdaysInMonth, remoteShare, daysOff, normalizeTime, nextQuarter, entryType, cents, parseNumber, nextNumber, invoiceItems, invoiceTotals, invoiceMissing } from "./web/lib.js";

assert.equal(p("2"), 2);
assert.equal(p("1.5"), 1.5);
assert.equal(p("1,5"), 1.5);
assert.equal(p("1:30"), 1.5);
assert.equal(p("90m"), 1.5);
assert.equal(p("2h"), 2);
assert.equal(p("1h30"), 1.5);
assert.equal(p("1h 30m"), 1.5);
for (const bad of ["", "abc", "0", "25", "1:75", "-1"]) assert.equal(p(bad), null, bad);

assert.equal(fmtHours(1.5), "1:30");
assert.equal(fmtHours(8), "8:00");

// September 2026 starts on a Tuesday, so the grid opens on Monday 31 August.
const g = monthGrid(new Date(2026, 8, 15));
assert.equal(iso(g[0][0]), "2026-08-31");
assert.equal(g.length, 5);
assert.equal(iso(g.at(-1)[6]), "2026-10-04");
assert.equal(iso(weekStart(new Date(2026, 8, 27))), "2026-09-21"); // Sunday belongs to the week before

const t = totals(
  [
    { clientId: "a", date: "2026-09-21", hours: 2 },
    { clientId: "b", date: "2026-09-22", hours: 3 },
    { clientId: "a", date: "2026-09-28", hours: 9 },
  ],
  "2026-09-21",
  "2026-09-28",
);
assert.equal(t.sum, 5);
assert.deepEqual(t.rows.map((r) => r.clientId), ["b", "a"]);

assert.deepEqual(
  earnings(
    [{ clientId: "a", hours: 2 }, { clientId: "b", hours: 3 }, { clientId: "c", hours: 1 }],
    [
      { id: "a", rate: 100 },
      { id: "b", rate: 50 },
      { id: "c", rate: null },
    ],
  ),
  350,
);

const located = [
  { date: "2026-09-21", hours: 3, location: "remote" },
  { date: "2026-09-22", hours: 1, location: "office" },
  { date: "2026-09-22", hours: 5 }, // old entry without a location: ignored
  { date: "2026-09-28", hours: 9, location: "office" }, // outside the range
];
assert.equal(remoteShare(located, "2026-09-21", "2026-09-28"), 75);
assert.equal(remoteShare([{ date: "2026-09-21", hours: 2 }], "2026-09-21", "2026-09-28"), null);

assert.equal(durationFromTimes("09:00", "11:30"), 2.5);
assert.equal(durationFromTimes("10:00", "09:00"), null);
assert.equal(weekdaysInMonth(new Date(2026, 8, 1)), 22);
assert.deepEqual(
  [
    ...daysOff(
      [
        { date: "2026-09-15", leaveType: "holiday", hours: 0 },
        { date: "2026-09-15", leaveType: "holiday", hours: 0 }, // same day counts once
        { date: "2026-09-19", leaveType: "vacation", hours: 0 }, // Saturday: not a workday
        { date: "2026-09-16", leaveType: "sick", hours: 8 }, // old sick entry with hours: still a whole day
        { date: "2026-09-17", leaveType: "vacation", hours: 0 },
        { date: "2026-09-18", leaveType: "other", hours: 4 }, // other leave has hours, not a day off
        { date: "2026-10-01", leaveType: "holiday", hours: 0 }, // other month
      ],
      "2026-09-01",
      "2026-10-01",
    ),
  ],
  [["2026-09-15", "holiday"], ["2026-09-16", "sick"], ["2026-09-17", "vacation"]],
);
assert.equal(weekWorkdaysInMonth(new Date(2026, 8, 21), new Date(2026, 8, 24)), 5);
assert.equal(weekWorkdaysInMonth(new Date(2026, 8, 28), new Date(2026, 9, 1)), 2); // Oct 1 and 2 only
assert.equal(weekWorkdaysInMonth(new Date(2026, 8, 28), new Date(2026, 8, 29)), 3); // Sep 28 to 30

for (const [i, o] of [["9", "09:00"], ["930", "09:30"], ["9:30", "09:30"], ["17.15", "17:15"], ["1230", "12:30"], ["24", null], ["9:75", null], ["abc", null], ["", null]]) assert.equal(normalizeTime(i), o, i);
assert.equal(nextQuarter(new Date(2026, 9, 22, 16, 13)), "16:15");
assert.equal(nextQuarter(new Date(2026, 9, 22, 16, 15)), "16:15");
assert.equal(nextQuarter(new Date(2026, 9, 22, 23, 58)), "23:45");

const kinds = [{ id: "a" }, { id: "p", personal: true }];
assert.deepEqual(
  [{ clientId: "a" }, { clientId: "a", billable: true }, { clientId: "a", billable: false }, { clientId: "p" }, { clientId: "p", billable: true }, { clientId: "leave" }].map((e) => entryType(e, kinds)),
  ["billable", "billable", "unbilled", "personal", "personal", "leave"],
);

// Invoices
assert.equal(cents(1.005), 1.01); // 1.005 * 100 is 100.49999999999999 in floats
assert.equal(cents(-1.005), -1.01);
for (const [i, o] of [["1 234,50", 1234.5], ["12", 12], ["", null], ["1,234.50", undefined], ["abc", undefined]]) assert.equal(parseNumber(i), o, i);
assert.equal(nextNumber(["2026009"]), "2026010");
assert.equal(nextNumber(["2026002", "", "2026001"]), "2026003"); // 001 came back last through Undo
assert.equal(nextNumber(["FV-09", "2027001"]), "2027002"); // a new series goes on
assert.equal(nextNumber(["2026007", "PRO"]), "2026008");
assert.equal(nextNumber(["FV-9", "FV-10"]), "FV-11");
assert.equal(nextNumber([], 2026), "2026001");

const rated = [{ id: "a", name: "A", rate: 40 }, { id: "b", name: "B", rate: 50 }];
const hours = [{ clientId: "a", hours: 100 }, { clientId: "b", hours: 82 }];
assert.deepEqual(invoiceItems({ unit: "MD", rate: 300, item: "Work" }, hours, rated, 8), [{ text: "Work", qty: 22.75, unit: "MD", price: 300 }]);
assert.deepEqual(invoiceItems({ unit: "h", item: "Work" }, hours, rated, 8).map((i) => [i.text, i.qty, i.price]), [["Work – A", 100, 40], ["Work – B", 82, 50]]);
assert.deepEqual(invoiceItems({ unit: "h", item: "Work" }, hours, rated.map((c) => ({ ...c, rate: 40 })), 8), [{ text: "Work", qty: 182, unit: "h", price: 40 }]);
assert.deepEqual(invoiceTotals([{ qty: 22.75, price: 300 }, { qty: 1, price: 0.99 }], 23), { lines: [6825, 0.99], base: 6825.99, vat: 1569.98, total: 8395.97 });
assert.equal(invoiceTotals([{ qty: 2, price: 10 }], null).total, 20);

const inv = { id: "1", number: "1", issued: "2026-11-30", delivered: "2026-11-30", due: "2026-12-30", items: [{ text: "Work", qty: 1, price: 1 }] };
const party = { name: "N", address: "A", iban: "I" };
assert.deepEqual(invoiceMissing(inv, party, { ...party, lang: "en" }, [inv]), []);
assert.deepEqual(invoiceMissing(inv, party, { ...party, lang: "en" }, [inv, { id: "2", number: "1" }]), ["a number that is not used yet"]);
assert.equal(invoiceMissing(inv, party, { ...party, lang: "sk" }, [inv]).length, 5); // both company ids, both tax ids, the register

console.log("ok");
