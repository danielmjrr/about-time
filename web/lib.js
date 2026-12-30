// Pure helpers, shared by the page and by test.js.

// What an entry counts as. Only billable hours reach totals, earnings and invoices. abouttime.py has the same rule.
export function entryType(e, clients) {
  if (e.clientId === "leave") return "leave";
  if (clients.find((c) => c.id === e.clientId)?.personal) return "personal";
  return e.billable === false ? "unbilled" : "billable"; // entries from before the flag have none and are billable
}

// Accepts "2", "1.5", "1,5", "1:30", "90m", "2h", "1h30", "1h 30m". Returns hours or null.
export function parseDuration(text) {
  const s = String(text).trim().toLowerCase().replace(",", ".");
  if (!s) return null;
  let m;
  if ((m = s.match(/^(\d+):([0-5]?\d)$/))) return +m[1] + +m[2] / 60;
  if ((m = s.match(/^(\d+(?:\.\d+)?)\s*m(?:in)?$/))) return +m[1] / 60;
  if ((m = s.match(/^(\d+(?:\.\d+)?)\s*h?(?:\s*(\d+)\s*m?)?$/))) {
    const h = +m[1] + (m[2] ? +m[2] / 60 : 0);
    return h > 0 && h <= 24 ? h : null;
  }
  return null;
}

// 1.5 -> "1:30", 8 -> "8:00"
export function fmtHours(h) {
  const mins = Math.round(h * 60);
  return `${Math.floor(mins / 60)}:${String(mins % 60).padStart(2, "0")}`;
}

export const iso = (d) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

export const fromIso = (s) => {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y, m - 1, d);
};

export function addDays(d, n) {
  const r = new Date(d);
  r.setDate(r.getDate() + n);
  return r;
}

// Monday of the week that holds d.
export const weekStart = (d) => addDays(new Date(d.getFullYear(), d.getMonth(), d.getDate()), -((d.getDay() + 6) % 7));

// Weeks (arrays of 7 dates, Monday first) that cover the month of d.
export function monthGrid(d) {
  const first = new Date(d.getFullYear(), d.getMonth(), 1);
  const last = new Date(d.getFullYear(), d.getMonth() + 1, 0);
  const weeks = [];
  for (let w = weekStart(first); w <= last; w = addDays(w, 7)) {
    weeks.push(Array.from({ length: 7 }, (_, i) => addDays(w, i)));
  }
  return weeks;
}

// Hours per client for entries with from <= date < to (ISO strings). Sorted, largest first.
export function totals(entries, from, to) {
  const by = new Map();
  for (const e of entries) {
    if (e.date >= from && e.date < to) by.set(e.clientId, (by.get(e.clientId) || 0) + e.hours);
  }
  const rows = [...by].map(([clientId, hours]) => ({ clientId, hours })).sort((a, b) => b.hours - a.hours);
  return { sum: rows.reduce((a, r) => a + r.hours, 0), rows };
}

// Percent of located hours that were remote, for entries with from <= date < to. Null when nothing has a location.
export function remoteShare(entries, from, to) {
  let remote = 0;
  let all = 0;
  for (const e of entries) {
    if (e.date < from || e.date >= to || !e.location) continue;
    all += e.hours;
    if (e.location === "remote") remote += e.hours;
  }
  return all ? Math.round((remote / all) * 100) : null;
}

// Hours x rate, summed. All rates use one currency. Clients without a rate earn nothing.
export function earnings(rows, clients) {
  let out = 0;
  for (const r of rows) {
    const c = clients.find((c) => c.id === r.clientId);
    if (c?.rate) out += r.hours * c.rate;
  }
  return out;
}

// "09:00", "11:30" -> 2.5. Null when the end is not after the start.
export function durationFromTimes(start, end) {
  const mins = (t) => {
    const [h, m] = t.split(":").map(Number);
    return h * 60 + m;
  };
  const d = mins(end) - mins(start);
  return d > 0 ? d / 60 : null;
}

// Leave types that take the whole day. They have no hours.
export const FULL_DAY = ["sick", "holiday", "vacation"];

// Monday-to-Friday dates with a full-day leave entry, for from <= date < to. Maps date -> leave type.
export function daysOff(entries, from, to) {
  const days = new Map();
  for (const e of entries) {
    if (FULL_DAY.includes(e.leaveType) && e.date >= from && e.date < to && fromIso(e.date).getDay() % 6) days.set(e.date, e.leaveType);
  }
  return days;
}

// Mondays to Fridays of the week that starts on ws and that fall in the month of d.
export function weekWorkdaysInMonth(ws, d) {
  let n = 0;
  for (let i = 0; i < 5; i++) {
    const x = addDays(ws, i);
    if (x.getMonth() === d.getMonth() && x.getFullYear() === d.getFullYear()) n++;
  }
  return n;
}

export function weekdaysInMonth(d) {
  let n = 0;
  for (let x = new Date(d.getFullYear(), d.getMonth(), 1); x.getMonth() === d.getMonth(); x = addDays(x, 1)) {
    if (x.getDay() % 6) n++;
  }
  return n;
}

// "9" -> "09:00", "930" -> "09:30", "9:30" -> "09:30". Null when it is not a time of day.
export function normalizeTime(text) {
  const m = String(text).trim().match(/^(\d{1,2})(?:[:.h]?(\d{2}))?$/);
  if (!m || +m[1] > 23 || +(m[2] || 0) > 59) return null;
  return `${m[1].padStart(2, "0")}:${m[2] || "00"}`;
}

// The next quarter hour at or after d, as "HH:MM". Never later than 23:45.
export function nextQuarter(d) {
  const q = Math.min(Math.ceil((d.getHours() * 60 + d.getMinutes()) / 15), 95);
  return `${String(q >> 2).padStart(2, "0")}:${String((q % 4) * 15).padStart(2, "0")}`;
}

export const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

// ---- invoices ----

// Rounds to cents, half away from zero. toPrecision drops float noise: 1.005 * 100 is 100.49999999999999.
export const cents = (n) => (Math.sign(n) * Math.round(Number((Math.abs(n) * 100).toPrecision(12)))) / 100;

// "1 234,50" -> 1234.5, "" -> null. Undefined when it is not a number, so "1,234.50" is never read as 1.234.
export function parseNumber(text) {
  const s = String(text).replace(/\s/g, "").replace(",", ".");
  if (!s) return null;
  return /^-?\d+(\.\d+)?$/.test(s) ? Number(s) : undefined;
}

// Follows the number of the last invoice and skips used ones: "2026009" -> "2026010", "FV-09" -> "FV-10".
// The first one is the year and 001.
export function nextNumber(used, year) {
  let next = used.filter((n) => /\d$/.test(n)).at(-1);
  if (!next) return `${year}001`;
  do next = next.replace(/\d+$/, (n) => String(Number(n) + 1).padStart(n.length, "0"));
  while (used.includes(next));
  return next;
}

// Invoice lines from hours per client, as totals() returns them. Man-days: one line for all clients together.
// Hours: one line, or one per client when their rates differ.
export function invoiceItems(customer, rows, clients, hoursPerDay) {
  const qty = (h) => Math.round(h * 1e4) / 1e4;
  const text = customer.item || "";
  const all = qty(rows.reduce((a, r) => a + r.hours, 0));
  if (customer.unit !== "h") return [{ text, qty: qty(all / hoursPerDay), unit: "MD", price: customer.rate ?? null }];
  const of = (r) => clients.find((c) => c.id === r.clientId);
  const rates = new Set(rows.map((r) => of(r)?.rate ?? null));
  if (rates.size < 2) return [{ text, qty: all, unit: "h", price: [...rates][0] ?? null }];
  return rows.map((r) => ({ text: [text, of(r).name].filter(Boolean).join(" – "), qty: qty(r.hours), unit: "h", price: of(r).rate ?? null }));
}

export function invoiceTotals(items, vatRate) {
  const lines = items.map((i) => cents((i.qty || 0) * (i.price || 0)));
  const base = cents(lines.reduce((a, x) => a + x, 0));
  const vat = cents((base * (vatRate || 0)) / 100);
  return { lines, base, vat, total: cents(base + vat) };
}

// Names of the fields an invoice still needs. A Slovak invoice also needs the company ids and the register entry.
export function invoiceMissing(inv, supplier, customer, invoices) {
  const sk = customer.lang === "sk";
  const need = (obj, who, fields) => fields.filter(([k]) => !obj[k]).map(([, label]) => `${who} ${label}`);
  return [
    ...need(inv, "invoice", [["number", "number"], ["issued", "issue date"], ["delivered", "delivery date"], ["due", "due date"]]),
    ...(inv.number && invoices.some((x) => x.id !== inv.id && x.number === inv.number) ? ["a number that is not used yet"] : []),
    ...need(supplier, "your", [["name", "name"], ["address", "address"], ["iban", "IBAN"], ...(sk ? [["ico", "company ID"], ["dic", "tax ID"], ["register", "register entry"]] : []), ...(supplier.vatRate ? [["icdph", "VAT ID"]] : [])]),
    ...need(customer, "customer", [["name", "name"], ["address", "address"], ...(sk ? [["ico", "company ID"], ["dic", "tax ID"]] : [])]),
    ...(inv.items.every((i) => i.text && i.qty && i.price) ? [] : ["text, quantity and price on every line"]),
  ];
}
