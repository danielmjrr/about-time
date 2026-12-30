// The printable page of one invoice: invoice.html?id=<invoice id>. The browser saves it as a PDF.
import { esc, fromIso, invoiceMissing, invoiceTotals } from "./lib.js";

const TEXT = {
  en: {
    locale: "en-GB", title: "Invoice", supplier: "Supplier", customer: "Customer", ico: "Company ID", dic: "Tax ID", icdph: "VAT ID",
    dates: "Dates", issued: "Issue date", delivered: "Delivery date", due: "Due date", order: "Order number",
    payment: "Payment", method: "Method", transfer: "bank transfer", bank: "Bank", vs: "Payment reference",
    item: "Item", qty: "Quantity", unit: "Unit", price: "Unit price", sum: "Total", base: "Subtotal", vat: "VAT", total: "Total due",
    noVat: "The supplier is not a VAT payer.",
  },
  sk: {
    locale: "sk-SK", title: "Faktúra", supplier: "Dodávateľ", customer: "Odberateľ", ico: "IČO", dic: "DIČ", icdph: "IČ DPH",
    dates: "Dátumy", issued: "Dátum vystavenia", delivered: "Dátum dodania", due: "Dátum splatnosti", order: "Číslo objednávky",
    payment: "Platba", method: "Forma úhrady", transfer: "prevodným príkazom", bank: "Banka", vs: "Variabilný symbol",
    item: "Položka", qty: "Množstvo", unit: "MJ", price: "Jedn. cena", sum: "Spolu", base: "Základ dane", vat: "DPH", total: "Celkom na úhradu",
    noVat: "Dodávateľ nie je platiteľom DPH.",
  },
};

function invoiceHtml(inv, supplier, customer, invoices) {
  const t = TEXT[customer.lang] || TEXT.en;
  const money = (n) => esc(new Intl.NumberFormat(t.locale, { style: "currency", currency: inv.currency }).format(n));
  const num = (n) => new Intl.NumberFormat(t.locale, { maximumFractionDigits: 4 }).format(n);
  const date = (s) => (s ? new Intl.DateTimeFormat(t.locale).format(fromIso(s)) : "");
  const sum = invoiceTotals(inv.items, supplier.vatRate);
  const missing = inv.sent ? [] : invoiceMissing(inv, supplier, customer, invoices); // checked before it was sent
  // Rows without a value are left out.
  const facts = (rows) => `<table class="facts">${rows.filter(([, v]) => v).map(([k, v]) => `<tr><td>${k}</td><td>${esc(v)}</td></tr>`).join("")}</table>`;
  const party = (title, p) => `<section><h2>${title}</h2><div class="name">${esc(p.name)}</div><div class="addr">${esc(p.address)}</div>
    ${facts([[t.ico, p.ico], [t.dic, p.dic], [t.icdph, p.icdph]])}</section>`;
  document.documentElement.lang = customer.lang || "en";
  document.title = [t.title, inv.number].filter(Boolean).join(" ");
  return `${missing.length ? `<p class="draft">DRAFT, missing: ${esc(missing.join(", "))}</p>` : ""}
    <header class="head"><h1>${t.title}</h1><strong>${esc(inv.number)}</strong></header>
    <div class="cols">${party(t.supplier, supplier)}${party(t.customer, customer)}</div>
    <div class="cols">
      <section><h2>${t.dates}</h2>${facts([[t.issued, date(inv.issued)], [t.delivered, date(inv.delivered)], [t.due, date(inv.due)], [t.order, inv.order]])}</section>
      <section><h2>${t.payment}</h2>${facts([[t.method, t.transfer], ["IBAN", supplier.iban], ["SWIFT", supplier.swift], [t.bank, supplier.bank], [t.vs, (inv.number || "").replace(/\D/g, "")]])}</section>
    </div>
    <table class="items">
      <thead><tr><th>${t.item}</th><th class="n">${t.qty}</th><th>${t.unit}</th><th class="n">${t.price}</th><th class="n">${t.sum}</th></tr></thead>
      <tbody>${inv.items.map((i, n) => `<tr><td>${esc(i.text)}</td><td class="n">${num(i.qty || 0)}</td><td>${esc(i.unit)}</td><td class="n">${money(i.price || 0)}</td><td class="n">${money(sum.lines[n])}</td></tr>`).join("")}</tbody>
    </table>
    <table class="totals">
      ${supplier.vatRate ? `<tr><td>${t.base}</td><td class="n">${money(sum.base)}</td></tr><tr><td>${t.vat} ${num(supplier.vatRate)} %</td><td class="n">${money(sum.vat)}</td></tr>` : ""}
      <tr class="grand"><td>${t.total}</td><td class="n">${money(sum.total)}</td></tr>
    </table>
    <div class="note">${supplier.vatRate ? "" : `${t.noVat}\n`}${esc(inv.note)}</div>
    <footer class="foot">${[supplier.name, supplier.register, supplier.email].filter(Boolean).map(esc).join(" · ")}</footer>`;
}

document.getElementById("print").addEventListener("click", () => window.print());

const id = new URLSearchParams(location.search).get("id");
fetch("/api/data")
  .then((r) => r.json())
  .then((db) => {
    const inv = (db.invoices || []).find((x) => x.id === id);
    if (!inv) throw new Error("no invoice");
    // A sent invoice carries its own copy of both parties. A draft uses the current details.
    const supplier = inv.supplier || db.settings?.supplier || {};
    const customer = inv.customer || db.customers.find((c) => c.id === inv.customerId) || {};
    document.getElementById("page").innerHTML = invoiceHtml(inv, supplier, customer, db.invoices);
  })
  .catch(() => { document.getElementById("page").textContent = "This invoice does not exist. Open it again from About Time."; });
