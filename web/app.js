import {
  parseDuration, fmtHours, iso, fromIso, addDays, weekStart, monthGrid,
  totals, earnings, durationFromTimes, weekdaysInMonth, weekWorkdaysInMonth, remoteShare, daysOff, FULL_DAY, normalizeTime, nextQuarter,
  esc, entryType, parseNumber, nextNumber, invoiceItems, invoiceTotals, invoiceMissing,
} from "./lib.js";

const PRESETS = ["#2F6FED", "#12A594", "#7C5CFF", "#E5A00D", "#D6457A", "#3AA55A", "#0EA5E9", "#F06B2C", "#9A6B3F", "#64748B"];
const CURRENCIES = Intl.supportedValuesOf("currency"); // every ISO 4217 code the browser knows

const $ = (s) => document.querySelector(s);
const fmtDate = (d, opts) => new Intl.DateTimeFormat(undefined, opts).format(d);
const money = (n) => new Intl.NumberFormat(undefined, { style: "currency", currency: currency(), maximumFractionDigits: 0 }).format(n);
// Leave is stored as an entry with this pseudo client. It never counts toward work totals or targets.
const LEAVE = { id: "leave", name: "On Leave", color: "#8a93a6" };
const isLeave = (e) => entryType(e, db.clients) === "leave";
// Personal projects are clients with personal: true. Their hours show on the calendar and in the legend,
// but never count toward totals, targets, earnings, the remote share or invoices.
const isPersonal = (e) => entryType(e, db.clients) === "personal";
const isWork = (e) => !isLeave(e) && !isPersonal(e);
// Unbilled work is extra time. It shows on the calendar but stays out of the totals. Older entries have no flag and are billable.
const isBilled = (e) => entryType(e, db.clients) === "billable";
const isUnbilled = (e) => entryType(e, db.clients) === "unbilled";
const isDayOff = (e) => FULL_DAY.includes(e.leaveType); // a whole day, shown and counted with no hours
// Tint and count word for each full-day leave type.
const DAY_OFF = { holiday: { color: "#d08a0e", noun: "holiday" }, vacation: { color: "#1f93b8", noun: "vacation day" }, sick: { color: "#c8507a", noun: "sick day" } };
const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
const client = (id) => (id === LEAVE.id ? LEAVE : db.clients.find((c) => c.id === id) || { name: "Deleted client", color: "#8a8f98" });

// Optional entry fields. Entries saved before these existed have none of them and still work.
const KINDS = [["work", "Work"], ["meeting", "Meeting"]];
const LOCATIONS = [["remote", "Remote"], ["office", "In-Office"]];
const LEAVE_TYPES = [["sick", "Sick"], ["holiday", "Holiday"], ["vacation", "Vacation"], ["other", "Other"]];
const BILLING = [["billed", "Billable"], ["unbilled", "Unbilled"]];
const TIMES = Array.from({ length: 96 }, (_, i) => `${String(i >> 2).padStart(2, "0")}:${String((i % 4) * 15).padStart(2, "0")}`);
const timeField = (id, label, value) => `<div class="field tp"><label for="${id}">${label}</label>
  <input id="${id}" autocomplete="off" inputmode="numeric" placeholder="09:00" aria-haspopup="listbox" value="${value}"><div class="tlist" role="listbox" tabindex="-1" hidden></div></div>`;
const QUICK = [[0.5, "30m"], [1, "1h"], [2, "2h"], [4, "4h"], [8, "8h"]];
const labelOf = (list, v) => list.find((x) => x[0] === v)?.[1];
const entryName = (e) => (isLeave(e) ? labelOf(LEAVE_TYPES, e.leaveType) || LEAVE.name : client(e.clientId).name);

const iconKey = (e) => (isLeave(e) ? e.leaveType : isPersonal(e) ? "personal" : e.location);

const svg = (d) => `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
const ICONS = {
  remote: svg('<path d="M3.5 11 12 4l8.5 7"/><path d="M5.5 9.5V20h13V9.5"/><path d="M10 20v-5.5h4V20"/>'),
  office: svg('<path d="M4.5 21V4.5A1.5 1.5 0 0 1 6 3h7.5A1.5 1.5 0 0 1 15 4.5V21"/><path d="M15 9h3a1.5 1.5 0 0 1 1.5 1.5V21M2.5 21h19M8 7h3.5M8 11h3.5M8 15h3.5"/>'),
  work: svg('<rect x="4" y="5" width="16" height="11" rx="1.5"/><path d="M2 19.5h20"/>'),
  meeting: svg('<circle cx="9" cy="8" r="3"/><path d="M3.5 19a5.5 5.5 0 0 1 11 0"/><circle cx="17" cy="9" r="2.5"/><path d="M16 14.1a4.5 4.5 0 0 1 5 4.4"/>'),
  sick: svg('<path d="M14 14.5V5a2 2 0 0 0-4 0v9.5a4 4 0 1 0 4 0Z"/><path d="M12 11v6"/>'),
  holiday: svg('<path d="M5.5 21V3.5"/><path d="M5.5 4h12.5l-2.8 4.25L18 12.5H5.5"/>'),
  vacation: svg('<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M9 7V5a1.5 1.5 0 0 1 1.5-1.5h3A1.5 1.5 0 0 1 15 5v2M3 12.5h18"/>'),
  billed: svg('<path d="M6 3h12v18l-3-2-3 2-3-2-3 2Z"/><path d="M9 8h6M9 12h6"/>'),
  unbilled: svg('<path d="M6 3h12v18l-3-2-3 2-3-2-3 2Z"/><path d="M3 4l18 16"/>'),
  personal: svg('<path d="m12 3.5 2.6 5.4 5.9.8-4.3 4.1 1 5.9-5.2-2.8-5.2 2.8 1-5.9-4.3-4.1 5.9-.8Z"/>'),
  other: svg('<rect x="3.5" y="5" width="17" height="15.5" rx="2"/><path d="M3.5 10h17M8 3v4M16 3v4"/>'),
};

let db = { clients: [], entries: [], customers: [], invoices: [], settings: {} };
let view = new Date(); // any date in the month on screen
let drawer = null; // { kind: "day", date }, "clients", "sheet" (clientId), "invoices", "invoice" (id), "customer" (id) or "supplier"
let form = freshForm();
let openPalette = null;
let lastDeleted = null; // { list: "entries" or "invoices", item }
let returnFocus = null;

function freshForm() {
  return { editId: null, clientId: null, kind: "", location: "", billable: true, leaveType: "", hours: "", start: "", end: "", note: "", showTimes: false };
}

const hoursPerDay = () => db.settings.hoursPerDay || 8;
// One currency for all rates. Older data kept a currency on each client: the first one is the default.
const currency = () => db.settings.currency || db.clients.find((c) => c.currency)?.currency || "USD";
const manDays = (h) => Math.round((h / hoursPerDay()) * 10) / 10;
// Target = one man-day for every workday: Monday to Friday, except public holidays.
// Sick, vacation and other leave stay in the target and fill the bar as leave. A week counts only its days in the month d.
const monthRange = (d) => [iso(new Date(d.getFullYear(), d.getMonth(), 1)), iso(new Date(d.getFullYear(), d.getMonth() + 1, 1))];
function weekRange(ws, d) {
  const [m0, m1] = monthRange(d);
  const [a, b] = [iso(ws), iso(addDays(ws, 7))];
  return [a > m0 ? a : m0, b < m1 ? b : m1];
}
const weekOff = (ws, d) => daysOff(db.entries, ...weekRange(ws, d));
const monthOff = (d) => daysOff(db.entries, ...monthRange(d));
const holidays = (off) => [...off.values()].filter((t) => t === "holiday").length;
const weekTarget = (ws, d) => (weekWorkdaysInMonth(ws, d) - holidays(weekOff(ws, d))) * hoursPerDay();
const monthTarget = (d) => (weekdaysInMonth(d) - holidays(monthOff(d))) * hoursPerDay();
// Leave hours per type for from <= date < to: a sick or vacation workday counts as one man-day.
function leaveRows(from, to) {
  const off = [...daysOff(db.entries, from, to).values()];
  const hourly = (t) => totals(db.entries.filter((e) => isLeave(e) && !isDayOff(e) && (e.leaveType || "other") === t), from, to).sum;
  return LEAVE_TYPES.filter(([t]) => t !== "holiday")
    .map(([t, name]) => ({ name, color: DAY_OFF[t]?.color || LEAVE.color, hours: off.filter((x) => x === t).length * hoursPerDay() + hourly(t), leave: true, fullDay: FULL_DAY.includes(t) }))
    .filter((r) => r.hours);
}
// "21 workdays, 2 sick days, 1 holiday". A holiday is not a workday. Sick and vacation days still are.
function workdaysText(weekdays, off) {
  const n = {};
  for (const t of off.values()) n[t] = (n[t] || 0) + 1;
  return [plural(weekdays - (n.holiday || 0), "workday"), ...FULL_DAY.filter((t) => n[t]).map((t) => plural(n[t], DAY_OFF[t].noun))].join(", ");
}

// ---- persistence ----

let saving = Promise.resolve(true);
function persist() {
  const body = JSON.stringify(db);
  saving = saving
    .then(() => fetch("/api/data", { method: "PUT", headers: { "Content-Type": "application/json" }, body }))
    .then((r) => { if (!r.ok) throw new Error(r.status); return true; })
    .catch(() => toast("Could not save. Click the About Time icon in the Dock, then try again."));
  return saving; // true when it is saved
}

// ---- rendering ----

function render() {
  renderTotals();
  renderGrid();
  if (drawer) renderDrawer();
}

function renderTotals() {
  const el = $("#totals");
  if (!db.clients.length) {
    el.innerHTML = `<div class="empty">
      <h2>Start with your clients</h2>
      <p>Add the clients you work for. Then click a day in the calendar to log time.</p>
      <button class="btn primary" data-act="openClients">Add clients</button></div>`;
    return;
  }
  const now = new Date();
  const ws = weekStart(now);
  const ms = new Date(view.getFullYear(), view.getMonth(), 1);
  const isThisMonth = ms.getMonth() === now.getMonth() && ms.getFullYear() === now.getFullYear();
  el.innerHTML =
    period("This week", workdaysText(weekWorkdaysInMonth(ws, now), weekOff(ws, now)), ws, addDays(ws, 7), weekTarget(ws, now), "week") +
    period(isThisMonth ? "This month" : fmtDate(ms, { month: "long", year: "numeric" }), workdaysText(weekdaysInMonth(ms), monthOff(ms)), ms, new Date(ms.getFullYear(), ms.getMonth() + 1, 1), monthTarget(ms), "month");
}

function period(title, sub, from, to, target, noun) {
  const t = totals(db.entries.filter(isBilled), iso(from), iso(to));
  const unbilled = totals(db.entries.filter(isUnbilled), iso(from), iso(to)).sum;
  const personal = totals(db.entries.filter(isPersonal), iso(from), iso(to)).rows;
  const leave = leaveRows(iso(from), iso(to));
  const leaveSum = leave.reduce((a, r) => a + r.hours, 0);
  const remote = remoteShare(db.entries.filter(isWork), iso(from), iso(to));
  const earn = earnings(t.rows, db.clients);
  const scale = Math.max(target, t.sum + leaveSum) || 1;
  const amount = (r) => {
    const c = client(r.clientId);
    return c.rate ? money(r.hours * c.rate) : "";
  };
  const stat = (value, label) => `<div class="stat"><b>${value}</b><span>${label}</span></div>`;
  const legend = [
    ...t.rows.map((r) => ({ name: client(r.clientId).name, color: client(r.clientId).color, hours: r.hours, amt: amount(r) })),
    ...leave,
  ];
  const tip = (r) => `${esc(r.name)} ${fmtHours(r.hours)}${r.amt ? `, ${r.amt}` : ""}`;
  // Sick and vacation days show only in the bar and the day count, so the legend stays on one row.
  const named = legend.filter((r) => !r.fullDay);
  return `<article class="period"><div class="p-in">
    <header class="p-head"><h2>${title}</h2><span class="range">${sub}</span></header>
    <p class="figure"><span class="big">${fmtHours(t.sum)}</span>${target ? `<span class="of">of ${fmtHours(target)}</span>` : ""}</p>
    <div class="stats">
      ${earn ? stat(money(earn), "earned") : ""}
      ${stat(manDays(t.sum).toLocaleString(), manDays(t.sum) === 1 ? "man-day" : "man-days")}
      ${remote != null ? stat(`${remote}%`, "remote") : ""}
    </div>
    <div class="strip" role="img" aria-label="${fmtHours(t.sum)} logged${leaveSum ? `, ${fmtHours(leaveSum)} on leave` : ""}${target ? ` of a ${fmtHours(target)} target` : ""}">
      <div class="fill">${legend.map((r) => `<span class="${r.leave ? "leave" : ""}" style="--c:${r.color};width:${(r.hours / scale) * 100}%" title="${tip(r)}"></span>`).join("")}</div>
      ${target ? `<span class="tick" style="left:${(target / scale) * 100}%"></span>` : ""}
    </div>
    ${named.length || unbilled || personal.length
      ? `<ul class="legend">${named.map((r) => `<li class="${r.leave ? "leave" : ""}" style="--c:${r.color}">
          <span class="dot"></span>${esc(r.name)} <b>${fmtHours(r.hours)}</b>${r.amt ? `<span class="amt">${r.amt}</span>` : ""}</li>`).join("")}
          ${unbilled ? `<li class="extra" title="Extra work you did not bill. Not in the totals.">+${fmtHours(unbilled)} unbilled</li>` : ""}
          ${personal.map((r) => `<li class="extra" style="--c:${client(r.clientId).color}" title="Personal project. Not in the totals.">${ICONS.personal}${esc(client(r.clientId).name)} ${fmtHours(r.hours)}</li>`).join("")}</ul>`
      : `<p class="hint legend">No time logged this ${noun}.</p>`}
  </div></article>`;
}

function renderGrid() {
  $("#monthTitle").textContent = fmtDate(view, { month: "long", year: "numeric" });
  const today = iso(new Date());
  const byDay = new Map();
  for (const e of db.entries) (byDay.get(e.date) || byDay.set(e.date, []).get(e.date)).push(e);

  const mon = weekStart(new Date());
  let html = Array.from({ length: 7 }, (_, i) => `<div class="wd">${fmtDate(addDays(mon, i), { weekday: "short" })}</div>`).join("");
  html += `<div class="wd wkh">Week</div>`;

  for (const week of monthGrid(view)) {
    let weekSum = 0;
    for (const d of week) {
      const key = iso(d);
      const list = byDay.get(key) || [];
      const sum = list.filter(isBilled).reduce((a, e) => a + e.hours, 0);
      weekSum += sum;
      // A day off tints the whole cell. Work on that day still shows as pills on top.
      const off = [...new Set(list.filter(isDayOff).map((e) => e.leaveType))];
      const offName = off.map((t) => labelOf(LEAVE_TYPES, t)).join(", ");
      // One pill per client, location and billable flag, and one per hourly leave type. Unbilled, personal and leave go last.
      const per = new Map();
      for (const e of list.filter((e) => !isDayOff(e))) {
        const k = isLeave(e) ? `leave:${e.leaveType || ""}` : `${e.clientId}|${e.location || ""}|${isUnbilled(e)}`;
        const icon = ICONS[iconKey(e)];
        const p = per.get(k) || per.set(k, { name: entryName(e), color: client(e.clientId).color, leave: isLeave(e), personal: isPersonal(e), unbilled: isUnbilled(e), icon, hours: 0 }).get(k);
        p.hours += e.hours;
      }
      const pills = [...per.values()].sort((a, b) => a.leave - b.leave || a.personal - b.personal || a.unbilled - b.unbilled || b.hours - a.hours);
      const cls = ["day", d.getMonth() !== view.getMonth() && "out", d.getDay() % 6 === 0 && "weekend", key === today && "today", off.length && "off"].filter(Boolean).join(" ");
      const label = `${fmtDate(d, { weekday: "long", day: "numeric", month: "long" })}, ${offName ? `${offName}, ` : ""}${sum ? `${fmtHours(sum)} logged` : "nothing logged"}`;
      html += `<button class="${cls}" data-date="${key}" aria-label="${label}" ${off.length ? `style="--off:${DAY_OFF[off[0]].color}"` : ""}>
        <span class="day-top"><span class="num">${d.getDate()}</span>${off.length ? `<span class="off-tag" title="${offName}">${ICONS[off[0]]}<span>${offName}</span></span>` : ""}${sum ? `<span class="sum">${fmtHours(sum)}</span>` : ""}</span>
        <span class="pills">${pills.map((p) => `<span class="pill ${p.leave ? "leave" : ""} ${p.unbilled ? "unbilled" : ""}" style="--c:${p.color}" title="${esc(p.name)} ${fmtHours(p.hours)}${p.unbilled ? ", unbilled" : ""}${p.personal ? ", personal" : ""}">${p.icon || "<i></i>"}<span class="name">${esc(p.name)}</span><b>${fmtHours(p.hours)}</b></span>`).join("")}
        <span class="more" hidden></span></span>
      </button>`;
    }
    html += weekCell(week, weekSum, byDay);
  }
  $("#grid").innerHTML = html;
  $("#grid").style.setProperty("--weeks", monthGrid(view).length);
  fitPills();
}

// Week column: hours, target, man-days, earnings and remote share for the week.
// The target counts the workdays of this week that fall in the month on screen.
function weekCell(week, sum, byDay) {
  const target = weekTarget(week[0], view);
  const work = week.flatMap((d) => (byDay.get(iso(d)) || []).filter(isWork));
  const t = totals(work.filter(isBilled), iso(week[0]), iso(addDays(week[6], 1)));
  const unbilled = work.filter(isUnbilled).reduce((a, e) => a + e.hours, 0);
  const earn = earnings(t.rows, db.clients);
  const remote = remoteShare(work, iso(week[0]), iso(addDays(week[6], 1)));
  return `<div class="wk ${sum ? "" : "wk-zero"}">
    <b>${fmtHours(sum)}</b>
    ${target ? `<span>of ${fmtHours(target)}</span>` : ""}
    <span>${manDays(sum).toLocaleString()} MD</span>
    ${earn ? `<span>${money(earn)}</span>` : ""}
    ${remote != null ? `<span>${remote}% remote</span>` : ""}
    ${unbilled ? `<span class="wk-extra" title="${fmtHours(unbilled)} unbilled. Not in the totals.">+${fmtHours(unbilled)}<span class="sr"> unbilled</span></span>` : ""}
  </div>`;
}

// Day cells shrink with the window. First drop the client names (compact), then the hours (tiny),
// then hide the chips that still do not fit and show "+N more".
function fitPills() {
  for (const day of document.querySelectorAll(".day")) {
    const pills = [...day.querySelectorAll(".pill")];
    const more = day.querySelector(".more");
    pills.forEach((p) => (p.hidden = false));
    more.hidden = true;
    day.classList.remove("compact", "tiny");
    if (day.scrollHeight > day.clientHeight) day.classList.add("compact");
    if (day.scrollHeight > day.clientHeight) day.classList.add("tiny"); // icons only, no hours
    // A day-off label that cannot show at least a short word keeps only its icon.
    const offText = day.querySelector(".off-tag span");
    if (offText) {
      offText.hidden = false;
      offText.hidden = offText.scrollWidth > offText.clientWidth + 2;
    }
    let shown = pills.length;
    while (shown && day.scrollHeight > day.clientHeight) {
      pills[--shown].hidden = true;
      more.textContent = `+${pills.length - shown} more`;
      more.hidden = false;
    }
  }
}
window.addEventListener("resize", fitPills);

function renderDrawer() {
  const el = $("#drawer");
  const html = { day: () => dayHtml(drawer.date), clients: clientsHtml, sheet: sheetHtml, invoices: invoicesHtml, invoice: invoiceHtml, customer: customerHtml, supplier: supplierHtml };
  el.innerHTML = html[drawer.kind]();
}

function dayHtml(date) {
  const d = fromIso(date);
  const list = db.entries.filter((e) => e.date === date);
  const hoursOf = (f) => list.filter(f).reduce((a, e) => a + e.hours, 0);
  const sum = hoursOf(isBilled);
  const unbilled = hoursOf(isUnbilled);
  const leave = hoursOf((e) => isLeave(e) && !isDayOff(e));
  const personal = hoursOf(isPersonal);
  const choices = db.clients.filter((c) => !c.archived || c.id === form.clientId);
  const selected = form.clientId || (choices.length === 1 ? choices[0].id : null);
  const off = [...new Set(list.filter(isDayOff).map((e) => labelOf(LEAVE_TYPES, e.leaveType)))];
  const summary = [...off, sum && `${fmtHours(sum)} logged`, unbilled && `${fmtHours(unbilled)} unbilled`, personal && `${fmtHours(personal)} personal`, leave && `${fmtHours(leave)} on leave`].filter(Boolean).join(", ");

  const entry = (e) => {
    const c = client(e.clientId);
    const where = isWork(e) ? labelOf(LOCATIONS, e.location) : "";
    const kind = isWork(e) && e.kind ? `<span class="kind" title="${labelOf(KINDS, e.kind)}">${ICONS[e.kind]}<span class="sr">${labelOf(KINDS, e.kind)}</span></span>` : "";
    return `<li><button class="entry ${form.editId === e.id ? "editing" : ""}" data-edit="${e.id}" style="--c:${c.color}">
        <span class="lead" ${where ? `title="${where}"` : ""}>${ICONS[iconKey(e)] || `<span class="dot"></span>`}${where ? `<span class="sr">${where}</span>` : ""}</span>
        <span class="who">${esc(entryName(e))}${kind}${isUnbilled(e) ? `<span class="tag">Unbilled</span>` : ""}</span>
        <span class="hrs">${isDayOff(e) ? "Whole day" : fmtHours(e.hours)}${e.start && !isDayOff(e) ? `<small>${e.start}–${e.end}</small>` : ""}</span>
        ${e.note ? `<span class="note">${esc(e.note)}</span>` : ""}</button>
      <button class="icon-btn del" data-del="${e.id}" aria-label="Delete ${esc(entryName(e))}${isDayOff(e) ? "" : ` ${fmtHours(e.hours)}`}">×</button></li>`;
  };

  const seg = (name, list, value, legend) => `<fieldset class="seg"><legend class="sr">${legend}</legend>
      ${list.map(([v, l]) => `<label><input type="radio" name="${name}" value="${v}" ${v === value ? "checked" : ""}><span>${ICONS[v]}${l}</span></label>`).join("")}</fieldset>`;
  const leaveSelected = selected === LEAVE.id;
  const workSelected = !leaveSelected && !client(selected).personal;
  const chip = (c) => `<label class="chip ${c.id === LEAVE.id ? "leave" : ""}" style="--c:${c.color}"><input type="radio" name="client" value="${c.id}" ${c.id === selected ? "checked" : ""}><span>${esc(c.name)}</span></label>`;
  const projects = choices.filter((c) => c.personal);

  const formHtml = `<form id="entryForm" novalidate>
      <h3>${form.editId ? "Edit time" : "Add time"}</h3>
      <fieldset class="chips"><legend class="lbl">Client</legend>
        ${[...choices.filter((c) => !c.personal), LEAVE].map(chip).join("")}
        ${projects.length ? `<span class="lbl">Personal projects</span>${projects.map(chip).join("")}` : ""}
      </fieldset>
      <div class="seg-row" id="workOpts" ${workSelected ? "" : "hidden"}><span class="lbl">Details</span>${seg("kind", KINDS, form.kind, "Type")}${seg("location", LOCATIONS, form.location, "Location")}</div>
      <div class="seg-row" id="leaveOpts" ${leaveSelected ? "" : "hidden"}><span class="lbl">Leave type</span>${seg("leaveType", LEAVE_TYPES, form.leaveType, "Leave type")}</div>
      <div id="timeBlock" ${leaveSelected && FULL_DAY.includes(form.leaveType) ? "hidden" : ""}>
        <div class="field">
          <label for="fHours">Hours</label>
          <div class="hours-row">
            <input id="fHours" inputmode="decimal" autocomplete="off" placeholder="2h or 1:30" value="${esc(form.hours)}">
            <div class="quick">${QUICK.map(([h, l]) => `<button type="button" class="q" data-hours="${h}">${l}</button>`).join("")}</div>
            <fieldset class="seg bill" id="billOpts" ${workSelected ? "" : "hidden"}><legend class="sr">Billing</legend>
              ${BILLING.map(([v, l]) => `<label title="${l}"><input type="radio" name="billing" value="${v}" ${v === (form.billable ? "billed" : "unbilled") ? "checked" : ""}><span>${ICONS[v]}<i class="sr">${l}</i></span></label>`).join("")}</fieldset>
          </div>
        </div>
        <button type="button" class="link" data-act="toggleTimes" aria-expanded="${form.showTimes}">${form.showTimes ? "Hide start and end time" : "Add start and end time"}</button>
        <div class="row2" id="times" ${form.showTimes ? "" : "hidden"}>
          ${timeField("fStart", "Start", form.start)}${timeField("fEnd", "End", form.end)}
        </div>
      </div>
      <label class="field">Note<input id="fNote" autocomplete="off" placeholder="What did you work on?" value="${esc(form.note)}"></label>
      <p class="err" id="fErr" role="alert"></p>
      <div class="form-actions">
        <button class="btn primary">${form.editId ? "Save changes" : "Save"}</button>
        ${form.editId ? `<button type="button" class="btn" data-act="cancelEdit">Cancel</button>` : ""}
      </div>
    </form>`;

  return `<div class="d-head">
      <h2 id="drawerTitle">${fmtDate(d, { weekday: "long", day: "numeric", month: "long" })}</h2>
      <button class="icon-btn" data-act="prevDay" aria-label="Previous day">‹</button>
      <button class="icon-btn" data-act="nextDay" aria-label="Next day">›</button>
      <button class="icon-btn" data-act="close" aria-label="Close">×</button>
    </div>
    <p class="d-sub">${summary || "Nothing logged yet"}</p>
    ${list.length ? `<p class="lbl">Logged</p><ul class="entries">${list.map(entry).join("")}</ul>` : ""}
    ${db.clients.length ? formHtml : `<p class="hint">Add a client first, then log time for it.</p><p><button class="btn primary" data-act="openClients">Add clients</button></p>`}`;
}

function clientsHtml() {
  const used = new Set(db.entries.map((e) => e.clientId));
  const row = (c) => `<li class="client-row ${c.archived ? "archived" : ""} ${c.personal ? "personal" : ""}" data-id="${c.id}">
      <button type="button" class="swatch" style="--c:${c.color}" data-act="palette" aria-label="Change color for ${esc(c.name)}" aria-expanded="${openPalette === c.id}"></button>
      <input data-field="name" value="${esc(c.name)}" aria-label="${c.personal ? "Project" : "Client"} name">
      ${c.personal ? "" : `<input data-field="rate" inputmode="decimal" value="${c.rate ?? ""}" placeholder="Rate" aria-label="Hourly rate for ${esc(c.name)}">`}
      ${used.has(c.id)
        ? `<button type="button" class="btn" data-act="${c.archived ? "restore" : "archive"}">${c.archived ? "Restore" : "Archive"}</button>`
        : `<button type="button" class="btn" data-act="deleteClient">Delete</button>`}
      ${openPalette === c.id ? `<div class="palette">
        ${PRESETS.map((p) => `<button type="button" data-color="${p}" style="--c:${p}" aria-label="Color ${p}" aria-pressed="${p === c.color}"></button>`).join("")}
        <label class="custom">Custom<input type="color" data-field="color" value="${c.color}"></label></div>` : ""}
    </li>`;
  const active = db.clients.filter((c) => !c.archived && !c.personal);
  const projects = db.clients.filter((c) => !c.archived && c.personal);
  const archived = db.clients.filter((c) => c.archived);
  return `<div class="d-head">
      <h2 id="drawerTitle">Settings</h2>
      <button class="icon-btn" data-act="close" aria-label="Close">×</button>
    </div>
    <h3>Clients</h3>
    <p class="d-sub">Click a color dot to change it. Rate is per hour.</p>
    ${active.length ? `<ul class="clients">${active.map(row).join("")}</ul>` : ""}
    <form id="addClient" class="add-client">
      <label class="sr" for="newClient">New client name</label>
      <input id="newClient" class="field-input" autocomplete="off" placeholder="New client name">
      <button class="btn primary">Add client</button>
    </form>
    <h3>Personal projects</h3>
    <p class="d-sub">Hours show on the calendar. They never count toward totals, targets or invoices.</p>
    ${projects.length ? `<ul class="clients">${projects.map(row).join("")}</ul>` : ""}
    <form id="addProject" class="add-client">
      <label class="sr" for="newProject">New project name</label>
      <input id="newProject" class="field-input" autocomplete="off" placeholder="New project name">
      <button class="btn primary">Add project</button>
    </form>
    ${archived.length ? `<h3>Archived</h3><p class="hint" style="margin-bottom:10px">Hidden when you log time. Their hours still count in totals.</p><ul class="clients">${archived.map(row).join("")}</ul>` : ""}
    <h3>Currency</h3>
    <div class="target field"><select id="currency" aria-label="Currency">${CURRENCIES.map((x) => `<option ${x === currency() ? "selected" : ""}>${x}</option>`).join("")}</select><span>for all rates and earnings</span></div>
    <h3>Targets</h3>
    <div class="target field"><input id="hoursPerDay" inputmode="decimal" value="${hoursPerDay()}" aria-label="Hours in one man-day"><span>hours in one man-day</span></div>
    <p class="hint">The target is one man-day for each workday. Workdays are Monday to Friday, except public holidays: ${fmtHours(monthTarget(view))} in ${fmtDate(view, { month: "long" })}.</p>`;
}

// ---- timesheet and invoices ----

// An input tied to one field of the open drawer's object (see drawerRoot). It saves when it changes.
const get = (obj, path) => path.split(".").reduce((o, k) => o?.[k], obj);
const bound = (path, label, attrs = "") => `<label class="field">${label}<input data-path="${path}" autocomplete="off" value="${esc(get(drawerRoot(), path))}" ${attrs}></label>`;
const NUM = `data-num inputmode="decimal"`;
const area = (path, label) => `<label class="field">${label}<textarea data-path="${path}" rows="2">${esc(get(drawerRoot(), path))}</textarea></label>`;
const pickOne = (path, legend, list, value) => `<div class="seg-row"><span class="lbl">${legend}</span><fieldset class="seg"><legend class="sr">${legend}</legend>
  ${list.map(([v, l]) => `<label><input type="radio" name="${path}" data-path="${path}" value="${v}" ${v === value ? "checked" : ""}><span>${l}</span></label>`).join("")}</fieldset></div>`;
const ids = () => `<div class="row2">${bound("ico", "Company ID (IČO)")}${bound("dic", "Tax ID (DIČ)")}</div>${bound("icdph", "VAT ID (IČ DPH)")}`;

function drawerRoot() {
  switch (drawer?.kind) {
    case "sheet": return { settings: db.settings, sheet: (client(drawer.clientId).sheet ||= {}) };
    case "invoice": return db.invoices.find((x) => x.id === drawer.id);
    case "customer": return db.customers.find((x) => x.id === drawer.id);
    case "supplier": return (db.settings.supplier ||= {});
  }
}

const monthKey = () => iso(view).slice(0, 7);
const monthName = () => fmtDate(view, { month: "long", year: "numeric" });
const exact = (n, cur) => new Intl.NumberFormat(undefined, { style: "currency", currency: cur }).format(n);
const drawerHead = (title, { months, back } = {}) => `<div class="d-head">
    ${back ? `<button class="icon-btn" data-act="openInvoices" aria-label="Back to invoices">‹</button>` : ""}
    <h2 id="drawerTitle">${title}</h2>
    ${months ? `<button class="icon-btn" data-act="prevMonth" aria-label="Previous month">‹</button><button class="icon-btn" data-act="nextMonth" aria-label="Next month">›</button>` : ""}
    <button class="icon-btn" data-act="close" aria-label="Close">×</button>
  </div>`;

function sheetHtml() {
  const head = drawerHead("Timesheet", { months: true }) + `<p class="d-sub">${monthName()}</p>`;
  const c = client(drawer.clientId);
  if (!c.id) return `${head}<p class="hint">Add a client first, then log time for it.</p><p><button class="btn primary" data-act="openClients">Add clients</button></p>`;
  const month = totals(db.entries.filter((e) => isBilled(e) || isPersonal(e)), ...monthRange(view)).rows;
  const hoursOf = (x) => month.find((r) => r.clientId === x.id)?.hours || 0;
  const hours = hoursOf(c);
  return `${head}
    <fieldset class="chips"><legend class="lbl">Client or project</legend>
      ${db.clients.filter((x) => !x.archived || x.id === c.id || hoursOf(x)).map((x) => `<label class="chip" style="--c:${x.color}"><input type="radio" name="sheetClient" value="${x.id}" ${x.id === c.id ? "checked" : ""}><span>${esc(x.name)}</span></label>`).join("")}
    </fieldset>
    <p class="d-figure"><b>${fmtHours(hours)}</b> ${manDays(hours).toLocaleString()} man-days</p>
    ${bound("settings.person", "Your full name")}
    ${bound("sheet.company", "Company", `placeholder="${esc(c.name)}"`)}
    ${bound("sheet.work", "Work description")}
    ${pickOne("sheet.notes", "Text for each day", [["true", "My notes"], ["false", "The same text"]], String(c.sheet?.notes !== false))}
    ${bound("sheet.text", c.sheet?.notes === false ? "Text" : "Text for a day without a note")}
    <div class="form-actions"><button class="btn primary" data-act="downloadSheet" ${hours ? "" : "disabled"}>Download .xlsx</button></div>
    ${hours ? "" : `<p class="hint">No time logged this month.</p>`}`;
}

// A sent invoice keeps its own copy of both parties, so later changes to the details never reach it.
const partiesOf = (inv) => [inv.supplier || db.settings.supplier || {}, inv.customer || db.customers.find((c) => c.id === inv.customerId) || {}];

function invoicesHtml() {
  const list = [...db.invoices].sort((a, b) => (b.issued || "").localeCompare(a.issued || "") || (b.number || "").localeCompare(a.number || ""));
  const row = (inv) => {
    const [supplier, customer] = partiesOf(inv);
    return `<li><button class="entry inv" data-open-invoice="${inv.id}">
      <span class="who">${esc(inv.number) || "No number"}${inv.sent ? "" : `<span class="tag">Draft</span>`}</span>
      <span class="hrs">${exact(invoiceTotals(inv.items, supplier.vatRate).total, inv.currency)}</span>
      <span class="note">${esc(customer.name)}, ${fmtDate(fromIso(`${inv.month}-01`), { month: "long", year: "numeric" })}</span></button></li>`;
  };
  return `${drawerHead("Invoices", { months: true })}
    <h3>New invoice for ${monthName()}</h3>
    ${db.customers.length ? `<ul class="rows">${db.customers.map((c) => `<li><span>${esc(c.name) || "New customer"}</span>
        <button class="btn" data-open-customer="${c.id}">Edit</button><button class="btn primary" data-new-invoice="${c.id}">Create</button></li>`).join("")}</ul>` : `<p class="hint gap">A customer is the company that you bill. One customer can cover the hours of several clients.</p>`}
    <div class="form-actions"><button class="btn" data-act="addCustomer">Add customer</button><button class="btn" data-act="openSupplier">Your details</button></div>
    ${list.length ? `<h3>All invoices</h3><ul class="entries">${list.map(row).join("")}</ul>` : ""}`;
}

function invoiceHtml() {
  const inv = drawerRoot();
  const [supplier, customer] = partiesOf(inv);
  const missing = inv.sent ? [] : invoiceMissing(inv, supplier, customer, db.invoices);
  return `${drawerHead(`Invoice ${esc(inv.number)}`, { back: true })}
    <p class="d-sub">${esc(customer.name)}, ${fmtDate(fromIso(`${inv.month}-01`), { month: "long", year: "numeric" })}</p>
    <fieldset class="plain" ${inv.sent ? "disabled" : ""}>
      <div class="row2">${bound("number", "Number")}${bound("order", "Order number")}</div>
      <div class="row2">${bound("issued", "Issue date", `type="date"`)}${bound("delivered", "Delivery date", `type="date"`)}</div>
      <div class="row2">${bound("due", "Due date", `type="date"`)}</div>
      ${inv.items.map((i, n) => `<h3>${inv.items.length > 1 ? `Line ${n + 1}` : "Line"}</h3>
        ${bound(`items.${n}.text`, "Text")}
        <div class="row2">${bound(`items.${n}.qty`, `Quantity (${esc(i.unit)})`, NUM)}${bound(`items.${n}.price`, `Price per ${esc(i.unit)}`, NUM)}</div>`).join("")}
      ${inv.sent ? "" : `<button type="button" class="link" data-act="refreshInvoice">Take the hours from the calendar again</button>`}
      ${area("note", "Note")}
    </fieldset>
    <p class="d-figure"><b id="invTotal">${exact(invoiceTotals(inv.items, supplier.vatRate).total, inv.currency)}</b> ${supplier.vatRate ? `with ${supplier.vatRate} % VAT` : "without VAT"}</p>
    <p class="hint gap" id="invMissing">${missing.length ? `Still missing: ${esc(missing.join(", "))}.` : ""}</p>
    <div class="form-actions">
      <a class="btn primary" href="invoice.html?id=${inv.id}" target="_blank" data-act="viewInvoice">Open and print</a>
      ${inv.sent ? `<button class="btn" data-act="reopenInvoice">Change back to draft</button>` : `<button class="btn" data-act="sendInvoice">Mark as sent</button><button class="btn" data-act="deleteInvoice">Delete</button>`}
    </div>
    <p class="hint gap">${inv.sent ? "A sent invoice is locked." : "Mark it as sent to lock it. Later changes to your details or the customer then leave it as it is."}</p>`;
}

function customerHtml() {
  const c = drawerRoot();
  return `${drawerHead("Customer", { back: true })}
    <p class="d-sub">The company on the invoice, and how you bill it.</p>
    ${bound("name", "Company name")}${area("address", "Address")}${ids()}
    <h3>Billing</h3>
    <fieldset class="chips"><legend class="lbl">Bill the hours of</legend>
      ${db.clients.filter((x) => !x.personal && (!x.archived || c.clientIds.includes(x.id))).map((x) => `<label class="chip" style="--c:${x.color}"><input type="checkbox" name="billClient" value="${x.id}" ${c.clientIds.includes(x.id) ? "checked" : ""}><span>${esc(x.name)}</span></label>`).join("") || `<span class="hint">Add your clients in Settings first.</span>`}
    </fieldset>
    ${pickOne("unit", "Unit", [["MD", "Man-days"], ["h", "Hours"]], c.unit)}
    ${c.unit === "MD" ? bound("rate", `Price of one man-day (${currency()})`, NUM) : `<p class="hint gap">The price is the hourly rate of each client in Settings.</p>`}
    ${bound("item", "Text of the invoice line")}
    <div class="row2">${bound("order", "Order number")}${bound("paymentDays", "Days to pay", NUM)}</div>
    ${pickOne("lang", "Invoice language", [["en", "English"], ["sk", "Slovak"]], c.lang)}
    ${db.invoices.some((x) => x.customerId === c.id) ? "" : `<div class="form-actions"><button class="btn" data-act="deleteCustomer">Delete customer</button></div>`}`;
}

function supplierHtml() {
  return `${drawerHead("Your details", { back: true })}
    <p class="d-sub">You, as the supplier on every invoice. Stored only on this computer.</p>
    ${bound("name", "Business name")}${area("address", "Address")}${ids()}
    ${bound("register", "Register entry")}${bound("email", "Email", `type="email"`)}
    <h3>Payment</h3>
    ${bound("iban", "IBAN")}<div class="row2">${bound("swift", "SWIFT")}${bound("bank", "Bank")}</div>
    ${bound("vatRate", "VAT rate in percent", `${NUM} placeholder="Empty: not a VAT payer"`)}`;
}

const lastDay = (d) => iso(new Date(d.getFullYear(), d.getMonth() + 1, 0));

function itemsFor(customer, month) {
  const d = fromIso(`${month}-01`);
  const rows = totals(db.entries.filter((e) => isBilled(e) && customer.clientIds.includes(e.clientId)), ...monthRange(d)).rows;
  return invoiceItems(customer, rows, db.clients, hoursPerDay());
}

function createInvoice(customerId) {
  const c = db.customers.find((x) => x.id === customerId);
  const issued = lastDay(view);
  const inv = {
    id: crypto.randomUUID(), customerId, month: monthKey(), number: nextNumber(db.invoices.map((x) => x.number), view.getFullYear()),
    issued, delivered: issued, due: iso(addDays(fromIso(issued), c.paymentDays ?? 30)), order: c.order || "", note: "",
    currency: currency(), items: itemsFor(c, monthKey()), sent: false,
  };
  db.invoices.push(inv);
  persist();
  openDrawer({ kind: "invoice", id: inv.id });
}

function updateBound(t) {
  const root = drawerRoot();
  const keys = t.dataset.path.split(".");
  const last = keys.pop();
  const obj = keys.reduce((o, k) => o[k], root);
  let v = t.value.trim();
  if ("num" in t.dataset) {
    v = parseNumber(v);
    if (v === undefined || v < 0 && !t.dataset.path.startsWith("items.")) {
      t.value = obj[last] ?? "";
      return toast("Enter a number, for example 1234.50.");
    }
  }
  if (t.dataset.path === "sheet.notes") v = v === "true";
  obj[last] = v;
  persist();
  // Radio buttons change which fields show. Text fields keep the page as it is, so the focus stays.
  if (t.type === "radio") {
    renderDrawer();
    return $(`[data-path="${t.dataset.path}"]:checked`)?.focus();
  }
  if (drawer.kind === "invoice") {
    const [supplier, customer] = partiesOf(root);
    const missing = invoiceMissing(root, supplier, customer, db.invoices);
    $("#invTotal").textContent = exact(invoiceTotals(root.items, supplier.vatRate).total, root.currency);
    $("#invMissing").textContent = missing.length ? `Still missing: ${missing.join(", ")}.` : "";
    $("#drawerTitle").textContent = `Invoice ${root.number}`;
  }
}

// ---- drawer ----

function openDrawer(next) {
  if (!drawer) returnFocus = document.activeElement;
  drawer = next;
  renderDrawer();
  $("#drawer").classList.add("open");
  $("#scrim").hidden = false;
  if (!["day", "clients"].includes(next.kind)) $("#drawer").querySelector("input:not(:disabled), .icon-btn")?.focus();
}

function closeDrawer() {
  document.activeElement?.blur(); // saves a field that is still being edited, while the drawer is open
  drawer = null;
  openPalette = null;
  $("#drawer").classList.remove("open");
  $("#scrim").hidden = true;
  // The calendar may have been drawn again: then the same day is a new button.
  (returnFocus?.isConnected ? returnFocus : $(`[data-date="${returnFocus?.dataset.date}"]`))?.focus();
}

function openDay(date) {
  form = freshForm();
  view = fromIso(date);
  openDrawer({ kind: "day", date });
  renderTotals();
  renderGrid();
  focusForm();
}

function focusForm() {
  const picked = $("#entryForm input[name=client]:checked");
  (picked ? $("#fHours") : $("#entryForm input[name=client]"))?.focus();
}

// ---- time picker ----

// A list of quarter hours under the box. End lists only the times after the start, each with its length.
function openTimes(input) {
  const list = input.nextElementSibling;
  const start = input.id === "fEnd" && normalizeTime($("#fStart").value);
  const value = normalizeTime(input.value) || "09:00";
  list.innerHTML = (start ? TIMES.filter((t) => t > start) : TIMES)
    .map((t) => `<button type="button" role="option" tabindex="-1" data-time="${t}" aria-selected="${t === value}">${t}${start ? `<small>${fmtHours(durationFromTimes(start, t))}</small>` : ""}</button>`)
    .join("");
  list.hidden = false;
  const at = [...list.children].find((b) => b.dataset.time >= value) || list.lastElementChild;
  if (at) list.scrollTop = at.offsetTop - (list.clientHeight - at.offsetHeight) / 2;
}

function syncHours() {
  const start = normalizeTime($("#fStart").value);
  const end = normalizeTime($("#fEnd").value);
  const h = start && end && durationFromTimes(start, end);
  if (h) $("#fHours").value = fmtHours(h);
}

document.addEventListener("focusin", (ev) => {
  if (ev.target.id === "fStart" || ev.target.id === "fEnd") openTimes(ev.target);
});
document.addEventListener("focusout", (ev) => {
  if (ev.target.id !== "fStart" && ev.target.id !== "fEnd") return;
  ev.target.nextElementSibling.hidden = true;
  ev.target.value = normalizeTime(ev.target.value) || ev.target.value;
  syncHours();
});
// Keeps the focus in the box while you click a time in the list.
document.addEventListener("mousedown", (ev) => {
  if (ev.target.closest(".tlist")) ev.preventDefault();
});

// ---- actions ----

function saveEntry() {
  const err = (m) => { $("#fErr").textContent = m; };
  const clientId = $("#entryForm input[name=client]:checked")?.value;
  const useTimes = !$("#times").hidden;
  const rawStart = useTimes ? $("#fStart").value.trim() : "";
  const rawEnd = useTimes ? $("#fEnd").value.trim() : "";
  const start = rawStart && normalizeTime(rawStart);
  const end = rawEnd && normalizeTime(rawEnd);
  let hours = parseDuration($("#fHours").value);
  const pick = (name) => $(`#entryForm input[name=${name}]:checked`)?.value;
  const extra = clientId === LEAVE.id ? { leaveType: pick("leaveType") } 
    : client(clientId).personal ? { billable: false } // other readers of the data then never bill it
    : { kind: pick("kind"), location: pick("location"), billable: pick("billing") !== "unbilled" };
  const work = clientId && isWork({ clientId });
  if (!clientId) return err("Pick a client, or On Leave.");
  if (clientId === LEAVE.id && !extra.leaveType) return err("Pick a leave type.");
  if (work && !extra.kind) return err("Pick Work or Meeting.");
  if (work && !extra.location) return err("Pick Remote or In-Office.");
  if (!isDayOff(extra) && (start === null || end === null)) return err("Enter times as 09:00 or 9:30.");
  if (isDayOff(extra)) {
    hours = 0; // A day off is a whole day with no time.
  } else if (start || end) {
    if (!start || !end) return err("Enter both start and end time, or neither.");
    hours = durationFromTimes(start, end);
    if (hours == null) return err("End time must be after start time.");
  } else if (hours == null) {
    return err("Enter hours, for example 2h, 1:30 or 90m.");
  }
  const entry = { id: form.editId || crypto.randomUUID(), date: drawer.date, clientId, ...extra, hours: Math.round(hours * 60) / 60, note: $("#fNote").value.trim() };
  if (start && !isDayOff(entry)) Object.assign(entry, { start, end });
  const i = db.entries.findIndex((e) => e.id === entry.id);
  if (i >= 0) db.entries[i] = entry;
  else db.entries.push(entry);
  const edited = form.editId;
  form = freshForm();
  persist();
  render();
  toast(`${edited ? "Updated" : "Saved"} ${isDayOff(entry) ? DAY_OFF[entry.leaveType].noun : `${fmtHours(entry.hours)} ${isLeave(entry) ? `on leave (${entryName(entry)})` : `${isUnbilled(entry) ? "unbilled " : ""}for ${client(clientId).name}`}`}`);
  focusForm();
}

function editEntry(id) {
  const e = db.entries.find((x) => x.id === id);
  form = { editId: e.id, clientId: e.clientId, kind: e.kind || "", location: e.location || "", billable: isPersonal(e) || e.billable !== false, leaveType: e.leaveType || "", hours: isDayOff(e) ? "" : fmtHours(e.hours), start: e.start || "", end: e.end || "", note: e.note || "", showTimes: !!e.start };
  renderDrawer();
  $("#fHours").focus();
}

function deleteEntry(id) {
  const e = db.entries.find((x) => x.id === id);
  lastDeleted = { list: "entries", item: e };
  db.entries = db.entries.filter((x) => x.id !== id);
  if (form.editId === id) form = freshForm();
  persist();
  render();
  toast(isDayOff(e) ? `Deleted ${DAY_OFF[e.leaveType].noun}` : `Deleted ${fmtHours(e.hours)} for ${entryName(e)}`, true);
}

function addClient(personal) {
  const box = personal ? "#newProject" : "#newClient";
  const input = $(box);
  const name = input.value.trim();
  if (!name) return input.focus();
  const used = new Set(db.clients.map((c) => c.color));
  db.clients.push({
    id: crypto.randomUUID(),
    name,
    color: PRESETS.find((p) => !used.has(p)) || PRESETS[db.clients.length % PRESETS.length],
    rate: null,
    archived: false,
    ...(personal && { personal }),
  });
  persist();
  render();
  $(box).focus();
}

function updateClient(id, field, value) {
  const c = db.clients.find((x) => x.id === id);
  if (field === "name") {
    if (!value.trim()) return renderDrawer();
    c.name = value.trim();
  } else if (field === "rate") {
    const n = parseNumber(value);
    if (n === undefined || n < 0) toast("Enter a number, for example 1234.50.");
    else c.rate = n || null;
    $(`[data-id="${id}"] [data-field=rate]`).value = c.rate ?? "";
  } else {
    c[field] = value;
  }
  persist();
  renderTotals();
  renderGrid();
  if (field === "color") renderDrawer();
}

let toastTimer;
function toast(msg, undo = false) {
  const el = $("#toast");
  el.innerHTML = `<span>${esc(msg)}</span>${undo ? `<button data-act="undo">Undo</button>` : ""}`;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (el.hidden = true), undo ? 8000 : 4000);
}

// ---- events ----

document.addEventListener("click", (ev) => {
  const t = ev.target.closest("[data-act], [data-date], [data-edit], [data-del], [data-color], [data-hours], [data-time], [data-open-invoice], [data-open-customer], [data-new-invoice]");
  if (!t) return;
  const rowId = t.closest("[data-id]")?.dataset.id;
  if (t.dataset.hours) {
    // A shortcut fills the hours box and clears start and end time, so the two cannot disagree.
    $("#fHours").value = fmtHours(+t.dataset.hours);
    $("#fStart").value = $("#fEnd").value = "";
    return $("#fHours").focus();
  }
  if (t.dataset.time) {
    const input = t.closest(".tp").querySelector("input");
    input.value = t.dataset.time;
    t.parentElement.hidden = true;
    syncHours();
    // After the start, go on to the end. Its list then shows only later times.
    return input.id === "fStart" ? $("#fEnd").focus() : undefined;
  }
  if (t.dataset.date) return openDay(t.dataset.date);
  if (t.dataset.edit) return editEntry(t.dataset.edit);
  if (t.dataset.del) return deleteEntry(t.dataset.del);
  if (t.dataset.openInvoice) return openDrawer({ kind: "invoice", id: t.dataset.openInvoice });
  if (t.dataset.openCustomer) return openDrawer({ kind: "customer", id: t.dataset.openCustomer });
  if (t.dataset.newInvoice) return createInvoice(t.dataset.newInvoice);
  if (t.dataset.color) {
    openPalette = null;
    return updateClient(rowId, "color", t.dataset.color);
  }
  const c = db.clients.find((x) => x.id === rowId);
  switch (t.dataset.act) {
    case "openClients": return openDrawer({ kind: "clients" }), $("#newClient").focus();
    case "close": return closeDrawer();
    case "openSheet": return openDrawer({ kind: "sheet", clientId: (db.clients.find((x) => !x.archived) || db.clients[0])?.id });
    case "openInvoices": return openDrawer({ kind: "invoices" });
    case "openSupplier": return openDrawer({ kind: "supplier" });
    case "addCustomer": {
      const n = { id: crypto.randomUUID(), name: "", address: "", clientIds: [], unit: "MD", rate: null, item: "", order: "", paymentDays: 30, lang: "en" };
      db.customers.push(n);
      persist();
      return openDrawer({ kind: "customer", id: n.id });
    }
    case "deleteCustomer":
      db.customers = db.customers.filter((x) => x.id !== drawer.id);
      lastDeleted = null; // Undo must not bring back an invoice of this customer
      $("#toast").hidden = true;
      persist();
      return openDrawer({ kind: "invoices" });
    // Both read the saved file, so the last change must be on disk first.
    case "downloadSheet":
      return saving.then((ok) => { if (ok) location.href = `/api/timesheet?${new URLSearchParams({ month: monthKey(), client: drawer.clientId })}`; });
    case "viewInvoice":
      ev.preventDefault();
      return saving.then((ok) => { if (ok) window.open(t.href, "_blank"); });
    case "refreshInvoice": {
      const inv = drawerRoot();
      inv.items = itemsFor(partiesOf(inv)[1], inv.month);
      persist();
      return renderDrawer();
    }
    case "sendInvoice": case "reopenInvoice": {
      const inv = drawerRoot();
      if (!inv.sent && invoiceMissing(inv, ...partiesOf(inv), db.invoices).length) return toast("Fill in the missing fields first.");
      inv.sent = !inv.sent;
      if (inv.sent) [inv.supplier, inv.customer] = structuredClone(partiesOf(inv));
      else { delete inv.supplier; delete inv.customer; }
      persist();
      return renderDrawer();
    }
    case "deleteInvoice":
      lastDeleted = { list: "invoices", item: drawerRoot() };
      db.invoices = db.invoices.filter((x) => x.id !== drawer.id);
      persist();
      openDrawer({ kind: "invoices" });
      return toast("Deleted the invoice", true);
    case "prevMonth": case "nextMonth":
      view = new Date(view.getFullYear(), view.getMonth() + (t.dataset.act === "nextMonth" ? 1 : -1), 1);
      render();
      if (drawer) $(`#drawer [data-act=${t.dataset.act}]`).focus();
      return;
    case "thisMonth": view = new Date(); return render();
    case "prevDay": return openDay(iso(addDays(fromIso(drawer.date), -1)));
    case "nextDay": return openDay(iso(addDays(fromIso(drawer.date), 1)));
    case "cancelEdit": form = freshForm(); renderDrawer(); return focusForm();
    case "toggleTimes": {
      form.showTimes = !form.showTimes;
      $("#times").hidden = !form.showTimes;
      t.textContent = form.showTimes ? "Hide start and end time" : "Add start and end time";
      t.setAttribute("aria-expanded", form.showTimes);
      if (form.showTimes) {
        $("#fStart").value ||= "09:00";
        const end = nextQuarter(new Date());
        if (!$("#fEnd").value && end > $("#fStart").value) $("#fEnd").value = end;
        syncHours();
        $("#fStart").focus();
      }
      return;
    }
    case "palette": openPalette = openPalette === rowId ? null : rowId; return renderDrawer();
    case "archive": c.archived = true; persist(); return render();
    case "restore": c.archived = false; persist(); return render();
    case "deleteClient":
      db.clients = db.clients.filter((x) => x.id !== rowId);
      persist();
      return render();
    case "undo":
      if (lastDeleted) db[lastDeleted.list].push(lastDeleted.item);
      lastDeleted = null;
      $("#toast").hidden = true;
      persist();
      return render();
  }
});

document.addEventListener("submit", (ev) => {
  ev.preventDefault();
  if (ev.target.id === "entryForm") saveEntry();
  if (ev.target.id === "addClient") addClient(false);
  if (ev.target.id === "addProject") addClient(true);
});

document.addEventListener("change", (ev) => {
  const t = ev.target;
  if (t.dataset.field) return updateClient(t.closest("[data-id]").dataset.id, t.dataset.field, t.value);
  if (t.dataset.path) return updateBound(t);
  if (t.name === "sheetClient") {
    drawer.clientId = t.value;
    renderDrawer();
    return $("[name=sheetClient]:checked").focus();
  }
  if (t.name === "billClient") {
    const c = drawerRoot();
    c.clientIds = t.checked ? [...c.clientIds, t.value] : c.clientIds.filter((id) => id !== t.value);
    return persist();
  }
  if (t.name === "client" || t.name === "leaveType") {
    const clientId = $("#entryForm input[name=client]:checked")?.value;
    const leave = clientId === LEAVE.id;
    const work = isWork({ clientId });
    $("#workOpts").hidden = !work;
    $("#leaveOpts").hidden = !leave;
    $("#billOpts").hidden = !work;
    $("#timeBlock").hidden = leave && FULL_DAY.includes($("#entryForm input[name=leaveType]:checked")?.value);
    return;
  }
  if (t.id === "currency") {
    db.settings.currency = t.value;
    persist();
    return render();
  }
  if (t.id === "hoursPerDay") {
    const n = parseFloat(t.value.replace(",", "."));
    if (n > 0 && n <= 24) db.settings.hoursPerDay = n;
    persist();
    return render();
  }
});

document.addEventListener("keydown", (ev) => {
  const list = $(".tlist:not([hidden])");
  if (ev.key === "Escape" && list) return (list.hidden = true);
  if (ev.key === "Escape" && drawer) closeDrawer();
});

// ---- start ----

fetch("/api/data")
  .then((r) => r.json())
  .then((data) => {
    db = { ...db, ...data, settings: { ...data.settings } };
    render();
  })
  .catch(() => toast("Could not load your data. Click the About Time icon in the Dock again."));
